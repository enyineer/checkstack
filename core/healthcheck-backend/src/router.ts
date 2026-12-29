import { isDeepStrictEqual } from "node:util";
import type { HeartbeatReader } from "./heartbeat";
import { readinessText } from "@checkstack/satellite-common";
import { readStrategyReadiness } from "./strategy-readiness";
import {
  assertSatellitesCanRun,
  type SatelliteReadinessReader,
} from "./satellite-readiness-guard";
import { ORPCError } from "@orpc/server";
import {
  readScopeOf,
  type RpcContext,
  type SafeDatabase,
  type SettingsService,
  implementContract,
  notFound,
} from "@checkstack/backend-api";
import {
  type HealthCheckRegistry,
  type CollectorRegistry,
  type StrategyTemplate,
} from "@checkstack/healthcheck-backend-api";
import {
  healthCheckContract,
  type StrategyTemplateDto,
} from "@checkstack/healthcheck-common";
import {
  describeDraftIssue,
  draftForTest,
  type CollectorConfigEntry,
  describeStrategyCategory,
  stateThresholdProblems,
} from "@checkstack/healthcheck-common";
import { type SignalService } from "@checkstack/signal-common";
import { describeActor } from "./config-change-log";
import {
  createHealthCheckMutations,
  type MutationActor,
} from "./config-mutations";
import {
  resolveResolutionRootFromStore,
  resolveScriptPackagesDir,
} from "@checkstack/script-packages-backend";
import { createHealthCheckWriteService, type HealthCheckService } from "./service";
import type { HealthCheckSecretsDeps } from "./config-secrets";
import {
  canReadRunScope,
  hasGlobalHistoryAccess,
  listManageableSystemIds,
  listTeamManageableConfigurationIds,
  resolveHistoryScope,
} from "./history-access";
import { withConfigurationNames } from "./run-names";
import { withRunExplanations } from "./run-explanation";
import {
  keepReadableConfigurations,
  statusVisibleCheckIds,
} from "./system-read-filter";
import {
  canReadConfigurationScope,
  canManageConfigurationByTeam,
  canReadConfiguration,
  listReadableSystemIds,
  resolveAssignmentRowScope,
  resolveAssociateConfigurationAccess,
} from "./assignment-access";
import {
  collectConfigurationIssues,
} from "./validate-configuration";
import {
  assertNewConfigurationValid,
  assertUpdatedConfigurationValid,
} from "./configuration-write-guard";
import { keptRulesOf } from "./ai/assertion-validation";
import { carryLegacyRules, configurationForApi } from "./assertion-sets";
import { assertConfigSecretReferencesAllowed } from "./secret-reference-access";
import { assertDestinationSecretsAllowed } from "./destination-secret-access";
import {
  decideStatusRunScope,
  resolveStatusRunFacts,
  statusRunScopeAllows,
  type StatusRunFilter,
} from "./status-run-scope";
import { runCollectorScriptTest } from "./collector-script-test";
import {
  rateLimitKeyOf,
  runTestNow,
  applyUpToStep,
  TestNowRequestError,
  type TestNowDeps,
  type TestNowRateLimiter,
} from "./test-now";
import { resolveTestNowAccess } from "./test-now-access";
import { readAuthorizedRun } from "./run-read-access";
import { resolveEffectiveEnvironments } from "./effective-environments";
import * as schema from "./schema";
import { toJsonSchemaWithChartMeta } from "./schema-utils";
import {
  extractErrorMessage,
  resolveOptionalText,
  resolveText,
  toRegistryMetaDto,
  type InferClient,
  type RegistryMetaDto,
  toJsonSchema,
} from "@checkstack/common";
import { CatalogApi } from "@checkstack/catalog-common";
import { MaintenanceApi } from "@checkstack/maintenance-common";
import type { EmitHookFn } from "@checkstack/backend-api";
import type { Logger } from "@checkstack/common";
import type { HealthCheckCache } from "./cache";
import {
  applySystemHealthOverrides,
  type SystemHealthOverrideReader,
} from "./system-health-override";
import type { DefinitionNames, SystemHealthStatusResponse } from "@checkstack/healthcheck-common";

/**
 * Creates the healthcheck router using contract-based implementation.
 *
 * Auth and access rules are automatically enforced via autoAuthMiddleware
 * based on the contract's meta.userType and meta.access.
 */

/** The change-log actor of an API write. */
/**
 * Narrow per-check entries of the system status reads to the checks the caller
 * may see (see `statusVisibleCheckIds`). ONE batched verdict over every check of
 * every entry the response carries (never per check); the system rollup
 * `status` is left as is. Returns the visibility predicate.
 */
async function checkVisibility({
  context,
  ids,
}: {
  context: Pick<RpcContext, "user" | "auth">;
  ids: string[];
}): Promise<(id: string) => boolean> {
  const visible = await statusVisibleCheckIds({
    user: context.user,
    auth: context.auth,
    ids,
  });
  return (id) => visible.has(id);
}

const apiActor = (user: RpcContext["user"]): MutationActor => ({
  source: "api",
  name: describeActor({ user, source: "api" }),
});

/** The registry metadata the strategy and collector DTOs carry beyond the label. */
function pickRegistryExtras({ meta }: { meta: RegistryMetaDto }) {
  return {
    docsUrl: meta.docsUrl,
    order: meta.order,
    deprecated: meta.deprecated,
    stability: meta.stability,
    since: meta.since,
    keywords: meta.keywords,
    capabilities: meta.capabilities,
  };
}

/** The group of a template that does not sit in its strategy's own. */
function templateCategory({ category }: { category: StrategyTemplate["category"] }) {
  if (category === undefined) return {};
  const { id, label, order } = describeStrategyCategory({ category });
  return { category: id, categoryLabel: label, categoryOrder: order };
}

/** A strategy's own templates followed by the ones other plugins contributed, as DTOs. */
function strategyTemplates({
  own,
  contributed,
}: {
  own: ReadonlyArray<StrategyTemplate> | undefined;
  contributed: ReadonlyArray<StrategyTemplate> | undefined;
}): StrategyTemplateDto[] | undefined {
  const all = [...(own ?? []), ...(contributed ?? [])];
  if (own === undefined && all.length === 0) return undefined;
  return all.map((template) => ({
    id: template.id,
    label: resolveText(template.label),
    ...templateCategory({ category: template.category }),
    description: resolveOptionalText(template.description),
    icon: template.icon,
    featured: template.featuredOrder,
    config: template.config,
    collectors: template.collectors.map((collector) => ({
      collectorId: collector.collectorId,
      config: collector.config,
      assertions: collector.assertions,
    })),
  }));
}

export const createHealthCheckRouter = (opts: {
  database: SafeDatabase<typeof schema>;
  /** Bulk heartbeat reads (shared-cache backed). Optional so tests can omit it. */
  heartbeatReader?: HeartbeatReader;
  registry: HealthCheckRegistry;
  /**
   * Templates other plugins contributed to a strategy (see
   * `healthCheckTemplateExtensionPoint`), appended to the strategy's own.
   * Optional so tests can omit it.
   */
  contributedTemplates?: (args: {
    strategyId: string;
    takenIds: string[];
  }) => StrategyTemplate[];
  collectorRegistry: CollectorRegistry;
  getEmitHook: () => EmitHookFn | undefined;
  cache: HealthCheckCache;
  settings: SettingsService;
  catalogClient: InferClient<typeof CatalogApi>;
  maintenanceClient: InferClient<typeof MaintenanceApi>;
  logger: Logger;
  /**
   * Broadcasts `healthcheck.config.changed` so every client's `[[healthcheck]]`
   * cache refreshes after a config/assignment mutation - the only way an
   * out-of-band write (AI assistant, GitOps, another pod/user) reaches an
   * already-open Health Checks list before the first run fires a status signal.
   * Optional so existing tests can omit it.
   */
  signalService?: SignalService;
  /**
   * Recompute and persist the system rollup `health` entity for a single
   * system, used by `pauseConfiguration` to drive the SLO engine when the
   * recomputed aggregate transitions (e.g. degraded → healthy when the
   * sole failing check is paused, which closes the open SLO downtime
   * event via the `HEALTH_ENTITY_KIND` "recovered" transition). Optional so
   * tests can omit it; when absent, pause just flips the flag and the next
   * run / the SLO self-heal converge the rollup lazily.
   */
  recomputeSystemRollupHealth?: (systemId: string) => Promise<void>;
  /**
   * Secrets channel for config credentials (extract-on-write, redact-on-read,
   * blank-keeps-existing on update). Optional only for tests; the real
   * router MUST receive it or writes would store inline secrets verbatim.
   */
  configSecrets?: HealthCheckSecretsDeps;
  /**
   * Reads active incident health overrides and folds them into the two
   * user-facing system-health reads (single + bulk) via worst-wins, so a system
   * shows the status an active incident forces even when its checks look fine.
   * Applied OUTSIDE the status cache (always live, so an override lifts the
   * instant its incident resolves) and ONLY in these RPC handlers - never in the
   * shared `getSystemHealthStatus` deriver, whose other callers (SLO downtime,
   * the AI signals scan, the persisted `health` entity) must stay checks-only.
   * Optional so tests / no-incident deployments simply skip the fold.
   */
  incidentHealthOverrideReader?: SystemHealthOverrideReader;
  /**
   * "Test now": the run dependencies (satellite routing, secrets) and the
   * per-user rate limiter on the shared cache. Optional for tests; without it
   * `testNow` answers that testing is unavailable.
   */
  /**
   * Test seam: a pre-built service in place of the one constructed from
   * `database`. The GitOps parity test drives the router and the GitOps kinds
   * against the SAME in-memory service; production never passes it.
   */
  service?: HealthCheckService;
  /**
   * What satellites report they can run (see `SatelliteReadinessReader`). With
   * it, an assignment or a "Test now" aimed at a satellite that reported it
   * cannot run the strategy is refused with a clear BAD_REQUEST.
   */
  readSatellites?: SatelliteReadinessReader;
  testNow?: {
    deps: Omit<TestNowDeps, "registry" | "collectorRegistry" | "logger">;
    rateLimiter: TestNowRateLimiter;
  };
}) => {
  const {
    database,
    registry,
    collectorRegistry,
    getEmitHook,
    cache,
    settings,
    catalogClient,
    maintenanceClient,
    logger,
    signalService,
    recomputeSystemRollupHealth,
    incidentHealthOverrideReader,
  } = opts;
  // Create service instance once - shared across all handlers
  const service =
    opts.service ??
    createHealthCheckWriteService({
      database,
      registry,
      collectorRegistry,
      settings,
      catalogClient,
      secrets: opts.configSecrets,
    });

  /**
   * The ONE write path shared with the GitOps kinds (see config-mutations.ts):
   * every config / assignment write below goes through it, so the side
   * effects (change log, cache, jobs, rollup recompute, hooks, broadcast)
   * cannot diverge between the API and GitOps.
   */
  const mutations = createHealthCheckMutations({
    service,
    database,
    registry,
    collectorRegistry,
    catalogClient,
    cache,
    getEmitHook,
    signalService,
    recomputeSystemRollupHealth,
    readSatellites: opts.readSatellites,
    logger,
  });

  /**
   * Fold active incident health overrides into a batch of checks-only system
   * statuses via worst-wins. Reads overrides for all systems in ONE incident RPC
   * (or none, when no reader is wired). Resilient by design: incidents are a
   * best-effort enrichment of health, so if the read fails the checks-only
   * statuses are returned unchanged rather than failing the whole health read.
   */
  const foldIncidentOverrides = async (
    statuses: Record<string, SystemHealthStatusResponse>,
  ): Promise<Record<string, SystemHealthStatusResponse>> => {
    const systemIds = Object.keys(statuses);
    if (!incidentHealthOverrideReader || systemIds.length === 0) {
      return statuses;
    }
    let overridesBySystem: Awaited<
      ReturnType<SystemHealthOverrideReader["getActiveOverrides"]>
    >;
    try {
      overridesBySystem =
        await incidentHealthOverrideReader.getActiveOverrides(systemIds);
    } catch (error) {
      logger.warn(
        "Failed to read incident health overrides; returning checks-only status",
        { error: extractErrorMessage(error) },
      );
      return statuses;
    }
    const folded: Record<string, SystemHealthStatusResponse> = {};
    for (const [systemId, base] of Object.entries(statuses)) {
      folded[systemId] = applySystemHealthOverrides({
        base,
        overrides: overridesBySystem[systemId] ?? [],
      });
    }
    return folded;
  };

  // Create contract implementer with context type AND auto auth middleware
  const os = implementContract(healthCheckContract);


  /**
   * Authorization + row scope of the cross-cutting status run reads
   * (`getHistory`, `getRunStats`), ENFORCED HERE (status-run-scope.ts): a
   * denial is FORBIDDEN, otherwise the OR-ed row clauses the service applies
   * in SQL (undefined = unrestricted). The candidate ids are the requested
   * system/configuration, or every one when the read is cross-cutting.
   */
  const resolveStatusRunScope = async ({
    context,
    systemId,
    configurationId,
  }: {
    context: RpcContext;
    systemId: string | undefined;
    configurationId: string | undefined;
  }): Promise<StatusRunFilter[] | undefined> => {
    if (context.user?.type === "service") return undefined;
    const [candidateSystemIds, candidateConfigurationIds] = await Promise.all([
      systemId ? [systemId] : service.getRunSystemIds(),
      configurationId ? [configurationId] : service.getConfigurationIds(),
    ]);
    const scope = decideStatusRunScope(
      await resolveStatusRunFacts({
        auth: context.auth,
        user: context.user,
        requestedSystemId: systemId,
        candidateSystemIds,
        candidateConfigurationIds,
      }),
    );
    if (scope.kind === "deny") {
      throw new ORPCError("FORBIDDEN", {
        message:
          "Health check status requires the health check status rule or a team grant on the system or the check",
      });
    }
    return scope.kind === "unrestricted" ? undefined : scope.clauses;
  };

  return os.router({
    getStrategies: os.getStrategies.handler(async () => {
      const readiness = new Map(
        await Promise.all(
          opts.registry
            .getStrategiesWithMeta()
            .map(
              async (r) =>
                [r.qualifiedId, await readStrategyReadiness({ strategy: r.strategy })] as const,
            ),
        ),
      );
      return opts.registry.getStrategiesWithMeta().map((r) => {
        const state = readiness.get(r.qualifiedId);
        const category = describeStrategyCategory(r.strategy);
        const meta = toRegistryMetaDto({
          definition: r.strategy,
          id: r.qualifiedId,
        });
        return {
          ...pickRegistryExtras({ meta }),
        id: r.qualifiedId, // Return fully qualified ID
        displayName: resolveText(r.strategy.label),
        description: resolveOptionalText(r.strategy.description),
        icon: r.strategy.icon,
        category: category.id,
        categoryLabel: category.label,
        categoryOrder: category.order,
        connectionIsTheCheck: r.strategy.connectionIsTheCheck,
        defaultStateThresholds: r.strategy.defaultStateThresholds,
        example: resolveText(r.strategy.example),
        templates: strategyTemplates({
          own: r.strategy.templates,
          contributed: opts.contributedTemplates?.({
            strategyId: r.qualifiedId,
            takenIds: (r.strategy.templates ?? []).map((template) => template.id),
          }),
        }),
        setupInstructions: resolveOptionalText(r.strategy.setupInstructions),
        ...(state && !state.ready ? { unavailableReason: readinessText({ location: "The Checkstack server", verdict: state }) } : {}),
        configSchema: toJsonSchema(r.strategy.config.schema),
        resultSchema: r.strategy.result
          ? toJsonSchemaWithChartMeta(r.strategy.result.schema)
          : undefined,
        aggregatedResultSchema: toJsonSchemaWithChartMeta(
          r.strategy.aggregatedResult.schema,
        ),
        };
      });
    }),

    getCollectors: os.getCollectors.handler(async ({ input }) => {
      // Get strategy to verify it exists
      const strategy = opts.registry.getStrategy(
        input.strategyId,
      );
      if (!strategy) {
        return [];
      }

      // Strategy ID is fully qualified: pluginId.strategyId
      // Extract the plugin ID (everything before the last dot)
      const lastDotIndex = input.strategyId.lastIndexOf(".");
      const pluginId =
        lastDotIndex > 0
          ? input.strategyId.slice(0, lastDotIndex)
          : input.strategyId;

      // Get collectors that support this strategy's plugin
      const registeredCollectors =
        opts.collectorRegistry.getCollectorsForPlugin({
          pluginId,
        });

      // A collector may require capability flags of the strategy it runs on
      // (`requiresCapabilities`); it is offered only where they are all truthy.
      const offered = registeredCollectors.filter(({ collector }) =>
        (collector.requiresCapabilities ?? []).every((flag) =>
          Boolean(strategy.capabilities?.[flag]),
        ),
      );

      return offered.map(({ qualifiedId, collector }) => ({
        ...pickRegistryExtras({
          meta: toRegistryMetaDto({ definition: collector, id: qualifiedId }),
        }),
        id: qualifiedId,
        displayName: resolveText(collector.label),
        description: resolveOptionalText(collector.description),
        configSchema: toJsonSchema(collector.config.schema),
        resultSchema: toJsonSchemaWithChartMeta(collector.result.schema),
        aggregatedResultSchema: collector.aggregatedResult
          ? toJsonSchemaWithChartMeta(collector.aggregatedResult.schema)
          : undefined,
        allowMultiple: collector.allowMultiple ?? false,
        result: collector.resultContract.toDto(),
        ...(collector.defaultRulesWhenUnruled ? { defaultRulesWhenUnruled: true } : {}),
      }));
    }),

    getDefinitionNames: os.getDefinitionNames.handler(async ({ input }) => {
      const collectors: DefinitionNames["collectors"] = {};
      for (const id of new Set(input.collectorIds)) {
        const registered = opts.collectorRegistry.getCollector(id);
        if (!registered) continue;
        collectors[id] = {
          displayName: resolveText(registered.collector.label),
          fields: Object.fromEntries(
            registered.collector.resultContract
              .toDto()
              .assertable.map((field) => [field.field, field.label]),
          ),
        };
      }
      const strategies: DefinitionNames["strategies"] = {};
      for (const id of new Set(input.strategyIds)) {
        const strategy = opts.registry.getStrategy(id);
        if (strategy) strategies[id] = resolveText(strategy.label);
      }
      return { collectors, strategies };
    }),

    testCollectorScript: os.testCollectorScript.handler(async ({ input }) => {
      // Resolve the managed npm-package root from the local store so a
      // collector test resolves the same allowlisted packages the real
      // collector would (plan §4.1). Filesystem-only; safety is the
      // runner's (auto-install disabled).
      const status = await resolveResolutionRootFromStore(
        resolveScriptPackagesDir(),
      );
      const resolutionRoot =
        status.mode === "ready" ? status.root : undefined;
      return runCollectorScriptTest({ input, deps: { resolutionRoot } });
    }),

    // UI/AI reads are ALWAYS redacted: `x-secret` fields (values, references,
    // internal markers alike) are stripped server-side. The editor renders a
    // blank secret input and blank-on-save means "keep existing".
    getConfigurations: os.getConfigurations.handler(async ({ context }) => {
      return {
        configurations: await service.getConfigurationsRedacted({
          scope: readScopeOf({ context }),
        }),
      };
    }),

    getConfiguration: os.getConfiguration.handler(
      async ({ input, context }) => {
        // Handler-side authorization (the contract's `access` is deliberately
        // empty - see the contract doc): global configuration read, a team
        // grant on the configuration, or read access to an ASSIGNED system.
        // An unauthorized caller gets the same `null` as a missing id,
        // so configuration ids don't leak existence. Fail-closed via
        // assignment-access.ts.
        const configuration = await service.getConfigurationRedacted(input.id);
        if (!configuration) return null;
        const allowed = await canReadConfigurationScope({
          auth: context.auth,
          user: context.user,
          configurationId: input.id,
          getAssignedSystemIds: () => service.getAssignedSystemIds(input.id),
        });
        if (!allowed) return null;
        return configuration;
      },
    ),

    createConfiguration: os.createConfiguration.handler(
      async ({ input, context }) => {
        // Newly referenced `${{ secrets.* }}` require global manage or
        // `secrets.secret-reference.operate` (see secret-reference-access.ts).
        assertConfigSecretReferencesAllowed({
          user: context.user,
          previous: undefined,
          next: input,
        });
        await assertNewConfigurationValid({
          input,
          registry,
          collectorRegistry,
        });
        const created = await mutations.createConfiguration({
          input,
          actor: apiActor(context.user),
        });
        // The response goes back to the editor: keep it redacted like reads.
        return configurationForApi(service.redactConfiguration(created));
      },
    ),

    validateConfiguration: os.validateConfiguration.handler(
      async ({ input }) => {
        // Deep validation WITHOUT persisting: resolve the strategy/collectors
        // against the live registries and run the same migrate-then-validate-
        // strict logic the create / gitops-apply path uses, so propose-time
        // errors match apply-time errors. Strategy/collector config (typed
        // `z.record(z.unknown())` on the input) is validated against each
        // registered schema, surfacing wrong types, missing required fields,
        // and unknown keys - not just missing-field presence.
        //
        // For an UPDATE (existingConfigurationId set), restore the stored
        // config's secrets into the proposed body first: reads are redacted,
        // so a kept secret arrives blank/absent and would otherwise fail a
        // required-secret check even though the apply path would preserve it.
        // The restored values are used ONLY to validate and never returned.
        let toValidate = input;
        if (input.existingConfigurationId) {
          const restored = await service.restoreSecretsForValidation({
            existingConfigurationId: input.existingConfigurationId,
            strategyId: input.strategyId,
            config: input.config,
            collectors: input.collectors,
          });
          toValidate = { ...input, ...restored };
        }
        const stored = input.existingConfigurationId
          ? await service.getConfiguration(input.existingConfigurationId)
          : undefined;
        const errors = await collectConfigurationIssues({
          input: toValidate,
          stored,
          registry: opts.registry,
          collectorRegistry: opts.collectorRegistry,
        });
        const thresholds = input.assignmentDefaults?.stateThresholds;
        if (thresholds && !isDeepStrictEqual(thresholds, stored?.assignmentDefaults?.stateThresholds)) {
          for (const { path, message } of stateThresholdProblems({ thresholds })) {
            errors.push({ path: ["assignmentDefaults", "stateThresholds", ...path], message });
          }
        }
        return { valid: errors.length === 0, errors };
      },
    ),

    updateConfiguration: os.updateConfiguration.handler(
      async ({ input, context }) => {
        // Only references NEWLY added versus the stored version are checked, so
        // existing configurations keep saving untouched.
        const stored = await service.getConfiguration(input.id);
        assertConfigSecretReferencesAllowed({
          user: context.user,
          previous: stored,
          next: input.body,
        });
        // The new strategy config / collector configs pass the same strict
        // schemas as a create: an unknown key or wrong type is refused here
        // instead of being silently dropped on write.
        await assertUpdatedConfigurationValid({
          body: input.body,
          stored,
          registry,
          collectorRegistry,
          restoreSecrets: ({ strategyId, config, collectors }) =>
            service.restoreSecretsForValidation({
              existingConfigurationId: input.id,
              strategyId,
              config,
              collectors: collectors as never,
            }),
        });
        // Changing a destination (host/url/port/proxy) while keeping a stored
        // secret (blank = keep) would send that secret to the new destination:
        // require re-entering it unless the caller may use secrets (see
        // destination-secret-access.ts).
        if (stored && (input.body.config || input.body.collectors)) {
          assertDestinationSecretsAllowed({
            user: context.user,
            strategySchema: registry.getStrategy(
              input.body.strategyId ?? stored.strategyId,
            )?.config.schema,
            storedConfig: stored.config,
            incomingConfig: input.body.config,
            storedCollectors: stored.collectors,
            incomingCollectors: input.body.collectors,
            getCollectorSchema: (collectorId) =>
              collectorRegistry.getCollector(collectorId)?.collector.config
                .schema,
          });
        }
        const result = await mutations.updateConfiguration({
          id: input.id,
          body: input.body,
          stored,
          actor: apiActor(context.user),
          queueManager: context.queueManager,
          secretDiffIncoming: {
            config: input.body.config,
            collectors: input.body.collectors,
          },
        });
        if (!result) {
          throw notFound({ what: "Configuration" });
        }
        // The response goes back to the editor: keep it redacted like reads.
        return configurationForApi(service.redactConfiguration(result.configuration));
      },
    ),

    deleteConfiguration: os.deleteConfiguration.handler(
      async ({ input, context }) => {
        await mutations.deleteConfiguration({
          id: input.id,
          actor: apiActor(context.user),
          queueManager: context.queueManager,
        });
      },
    ),

    pauseConfiguration: os.pauseConfiguration.handler(async ({ input, context }) => {
      // Recomputes the rollup of every system the check is assigned to, so a
      // degraded -> healthy edge closes the SLO downtime it held open.
      await mutations.pauseConfiguration({
        id: input.id,
        actor: apiActor(context.user),
      });
    }),

    resumeConfiguration: os.resumeConfiguration.handler(async ({ input, context }) => {
      // Intentionally NO rollup recompute on resume (see config-mutations.ts).
      await mutations.resumeConfiguration({
        id: input.id,
        actor: apiActor(context.user),
      });
    }),

    getSystemConfigurations: os.getSystemConfigurations.handler(
      async ({ input, context }) => {
        // Redacted like every other UI config read - x-secret fields stripped.
        // The parent gate authorized the SYSTEM; a team-private check on it
        // stays hidden from callers who cannot read it.
        return keepReadableConfigurations({
          user: context.user,
          auth: context.auth,
          configurations: await service.getSystemConfigurationsRedacted(
            input.systemId,
          ),
        });
      },
    ),

    getSystemAssociations: os.getSystemAssociations.handler(
      async ({ input, context }) => {
        const associations = await service.getSystemAssociations(input.systemId);
        const isVisible = await checkVisibility({
          context,
          ids: associations.map((row) => row.configurationId),
        });
        return associations.filter((row) => isVisible(row.configurationId));
      },
    ),

    getConfigurationAssignments: os.getConfigurationAssignments.handler(
      async ({ input, context }) => {
        // Handler-side authorization (the contract's `access` is deliberately
        // empty - see the contract doc): global configuration read, or a team
        // role that manages the configuration, sees every row; otherwise rows
        // are filtered to the systems the caller may read; neither is
        // forbidden. Fail-closed via assignment-access.ts.
        const user = context.user;
        const rows = await service.getConfigurationAssignments(input.configurationId);

        let visibleRows = rows;
        const isService = user?.type === "service";
        if (!isService) {
          if (!user || (user.type !== "user" && user.type !== "application")) {
            throw new ORPCError("FORBIDDEN", {
              message:
                "Assignment details require health check read access (globally, or via a team role on the configuration or an assigned system)",
            });
          }
          // The platform verdicts include team inheritance and private-system
          // propagation, so a Viewer on ONE assigned system reads the
          // configuration but is scoped to the rows they may read.
          const canRead = await canReadConfiguration({
            auth: context.auth,
            user,
            configurationId: input.configurationId,
          });
          const canManage = canRead
            ? await canManageConfigurationByTeam({
                auth: context.auth,
                user,
                configurationId: input.configurationId,
              })
            : false;
          const readableSystemIds = await listReadableSystemIds({
            auth: context.auth,
            user,
            allSystemIds: rows.map((row) => row.systemId),
          });
          const scope = resolveAssignmentRowScope({
            user,
            canRead,
            canManage,
            readableSystemIds,
          });
          if (scope.kind === "forbidden") {
            throw new ORPCError("FORBIDDEN", {
              message:
                "Assignment details require health check read access (globally, or via a team role on the configuration or an assigned system)",
            });
          }
          if (scope.kind === "scoped") {
            const readable = new Set(scope.systemIds);
            visibleRows = rows.filter((row) => readable.has(row.systemId));
          }
        }

        if (visibleRows.length === 0) return [];

        // Resolve system display names in ONE trusted S2S call (names live in
        // the catalog plugin); fall back to the id if a system vanished.
        const { systems } = await catalogClient.listSystems();
        const nameById = new Map(systems.map((s) => [s.id, s.name]));
        return visibleRows.map((row) => ({
          ...row,
          systemName: nameById.get(row.systemId) ?? row.systemId,
        }));
      },
    ),

    getBulkAssignedHealthCheckCounts:
      os.getBulkAssignedHealthCheckCounts.handler(async ({ input }) => {
        // ONE grouped query for the whole visible system list (replaces the
        // per-row getSystemAssociations N+1). record gating on the contract
        // drops counts for systems the caller may not read.
        const counts = await service.getBulkAssignedHealthCheckCounts(
          input.systemIds,
        );
        return { counts };
      }),

    resolveEnqueueEnvironments: os.resolveEnqueueEnvironments.handler(
      async ({ input }) => {
        // Delegates to the same resolution the run_now automation + scheduler
        // use, so a cross-plugin one-off run (e.g. logstream fast-path) targets
        // exactly the environment slices the executor accepts.
        const environmentIds = await service.resolveEnqueueEnvironmentIds({
          systemId: input.systemId,
          configurationId: input.configurationId,
          catalogClient,
        });
        return { environmentIds };
      },
    ),

    associateSystem: os.associateSystem.handler(async ({ input, context }) => {
      // Handler-side authorization on the ATTACHED configuration (the
      // contract's parent only covers the system). See
      // `resolveAssociateConfigurationAccess` in assignment-access.ts.
      const user = context.user;
      const configurationId = input.body.configurationId;
      const assignedSystemIds =
        await service.getAssignedSystemIds(configurationId);
      const alreadyAssociated = assignedSystemIds.includes(input.systemId);
      let canRead = false;
      if (
        !alreadyAssociated &&
        user &&
        (user.type === "user" || user.type === "application")
      ) {
        canRead = await canReadConfiguration({
          auth: context.auth,
          user,
          configurationId,
        });
      }
      if (
        !resolveAssociateConfigurationAccess({
          user,
          alreadyAssociated,
          canRead,
        })
      ) {
        throw new ORPCError("FORBIDDEN", {
          message:
            "Assigning this health check requires read access to the configuration (globally, or via a team role on it or on a system it is assigned to)",
        });
      }
      await mutations.associateSystem({
        assignment: {
          systemId: input.systemId,
          configurationId: input.body.configurationId,
          enabled: input.body.enabled,
          stateThresholds: input.body.stateThresholds,
          satelliteIds: input.body.satelliteIds,
          satelliteEnvironmentIds: input.body.satelliteEnvironmentIds,
          environmentIds: input.body.environmentIds,
          includeLocal: input.body.includeLocal,
          notificationPolicy: input.body.notificationPolicy,
          recoverySeconds: input.body.recoverySeconds,
          inherit: input.body.inherit,
        },
        actor: apiActor(user),
        queueManager: context.queueManager,
        alreadyAssociated,
      });
    }),

    createAndAssign: os.createAndAssign.handler(async ({ input, context }) => {
      assertConfigSecretReferencesAllowed({
        user: context.user,
        previous: undefined,
        next: input.configuration,
      });
      await assertNewConfigurationValid({
        input: input.configuration,
        registry,
        collectorRegistry,
      });
      // Atomic create + assign in one transaction so the common 1-1 case can
      // never leave a dormant, unassigned check.
      const configuration = await mutations.createAndAssign({
        input: {
          configuration: input.configuration,
          systemId: input.systemId,
          enabled: input.enabled,
          stateThresholds: input.stateThresholds,
          satelliteIds: input.satelliteIds,
          satelliteEnvironmentIds: input.satelliteEnvironmentIds,
          environmentIds: input.environmentIds,
          includeLocal: input.includeLocal,
          notificationPolicy: input.notificationPolicy,
          recoverySeconds: input.recoverySeconds,
          inherit: input.inherit,
        },
        actor: apiActor(context.user),
        queueManager: context.queueManager,
      });
      // The response goes back to the caller (wizard / AI tool): redact it
      // like every other config read/write response.
      return configurationForApi(service.redactConfiguration(configuration));
    }),

    disassociateSystem: os.disassociateSystem.handler(async ({ input, context }) => {
      await mutations.disassociateSystem({
        systemId: input.systemId,
        configurationId: input.configurationId,
        actor: apiActor(context.user),
        queueManager: context.queueManager,
      });
    }),

    getRetentionConfig: os.getRetentionConfig.handler(async ({ input }) => {
      return service.getRetentionConfig(input.systemId, input.configurationId);
    }),

    updateRetentionConfig: os.updateRetentionConfig.handler(
      async ({ input }) => {
        await service.updateRetentionConfig(
          input.systemId,
          input.configurationId,
          input.retentionConfig,
        );
      },
    ),

    getHistory: os.getHistory.handler(async ({ input, context }) => {
      // Authorized and row-scoped in the handler (status-run-scope.ts).
      const scope = await resolveStatusRunScope({
        context,
        systemId: input.systemId,
        configurationId: input.configurationId,
      });
      return service.getHistory({ ...input, scope });
    }),

    getRunStats: os.getRunStats.handler(async ({ input, context }) => {
      const scope = await resolveStatusRunScope({
        context,
        systemId: input.systemId,
        configurationId: input.configurationId,
      });
      return service.getRunStats({ ...input, scope });
    }),

    // System-level aggregate over all of a system's runs: no check name or id,
    // so the system gate alone is enough (a rollup fact, like the status).
    getBulkRunStats: os.getBulkRunStats.handler(async ({ input }) => {
      return { stats: await service.getBulkRunStats(input) };
    }),

    getSystemCheckHeartbeats: os.getSystemCheckHeartbeats.handler(
      async ({ input, context }) => {
        const checks = await service.getSystemCheckHeartbeats(input);
        const isVisible = await checkVisibility({
          context,
          ids: Object.keys(checks),
        });
        return {
          checks: Object.fromEntries(
            Object.entries(checks).filter(([configurationId]) =>
              isVisible(configurationId),
            ),
          ),
        };
      },
    ),

    getDetailedHistory: os.getDetailedHistory.handler(
      async ({ input, context }) => {
        // Handler-side authorization (the contract's `access` is deliberately
        // empty - see the contract doc): global `configuration.manage` (or a
        // trusted service) gets the full feed; a team-scoped caller gets the
        // feed filtered to the configurations their teams manage PLUS all
        // runs of the systems they manage (a system's owning team sees every
        // run of that system); everyone else is forbidden. Fail-closed via
        // history-access.ts.
        const user = context.user;
        let accessibleConfigurationIds: string[] = [];
        let accessibleSystemIds: string[] = [];
        if (
          user &&
          (user.type === "user" || user.type === "application") &&
          !hasGlobalHistoryAccess(user)
        ) {
          const configs = await service.getConfigurations();
          [accessibleConfigurationIds, accessibleSystemIds] =
            await Promise.all([
              listTeamManageableConfigurationIds({
                auth: context.auth,
                user,
                allConfigurationIds: configs.map((c) => c.id),
              }),
              listManageableSystemIds({
                auth: context.auth,
                user,
                allSystemIds: await service.getRunSystemIds(),
              }),
            ]);
        }
        const scope = resolveHistoryScope({
          user,
          accessibleConfigurationIds,
          accessibleSystemIds,
        });
        if (scope.kind === "forbidden") {
          throw new ORPCError("FORBIDDEN", {
            message:
              "Run history requires health check manage access (globally, or via a team grant on a configuration or system)",
          });
        }
        const page = await service.getDetailedHistory(
          scope.kind === "all"
            ? input
            : {
                ...input,
                teamScope: {
                  configurationIds: scope.configurationIds,
                  systemIds: scope.systemIds,
                },
              },
        );
        // Name each run's check, so the run list never shows a raw id, and
        // explain each run (item names, rules in field labels) for the list
        // rows, the rule filter and the AI run tools.
        const configurationIds = page.runs.map((run) => run.configurationId);
        const [names, checksById] = await Promise.all([
          service.getConfigurationNames({ ids: configurationIds }),
          service.getExplainedChecks({ ids: configurationIds }),
        ]);
        return {
          ...page,
          runs: await withRunExplanations({
            runs: withConfigurationNames({ runs: page.runs, names }),
            checksById,
            collectorRegistry: opts.collectorRegistry,
            strategyRegistry: registry,
          }),
        };
      },
    ),

    getRunById: os.getRunById.handler(async ({ input, context }) =>
      // Authorized against the FETCHED run's own configuration/system; an
      // unauthorized caller gets the same `undefined` as a missing run.
      readAuthorizedRun({
        runId: input.runId,
        getRun: (runId) => service.getRunById({ runId }),
        canRead: (scope) =>
          canReadRunScope({ auth: context.auth, user: context.user, ...scope }),
        read: async (run) => {
          // Explained against the check's current collectors (item names,
          // rules in field labels), the same words as the list and AI tools.
          const checksById = await service.getExplainedChecks({ ids: [run.configurationId] });
          const [explained] = await withRunExplanations({
            runs: [run],
            checksById,
            collectorRegistry: opts.collectorRegistry,
            strategyRegistry: registry,
            detail: true,
          });
          return explained;
        },
      }),
    ),

    testNow: os.testNow.handler(async ({ input, context }) => {
      if (!opts.testNow) {
        throw new ORPCError("SERVICE_UNAVAILABLE", {
          message: "Testing a check is not available on this instance.",
        });
      }
      // Handler-enforced beyond the type gate: an edit's stored secrets and a
      // system's metadata both reach the run (see test-now-access.ts).
      const access = await resolveTestNowAccess({
        auth: context.auth,
        user: context.user,
        existingConfigurationId: input.existingConfigurationId,
        systemId: input.systemId,
      });
      if (!access.allowed) {
        throw new ORPCError("FORBIDDEN", { message: access.message });
      }

      // A test runs a real probe: limit it per caller across every pod.
      const rate = await opts.testNow.rateLimiter.take({
        key: rateLimitKeyOf(context.user),
      });
      if (!rate.allowed) {
        const seconds = Math.ceil(rate.retryAfterMs / 1000);
        throw new ORPCError("TOO_MANY_REQUESTS", {
          message: `Too many test runs. Try again in ${seconds}s.`,
          data: { retryAfterMs: rate.retryAfterMs },
        });
      }

      const stored = input.existingConfigurationId
        ? await service.getConfiguration(input.existingConfigurationId)
        : undefined;
      if (input.existingConfigurationId && !stored) {
        throw notFound({ what: "Configuration" });
      }
      // The same secret guards as saving: a NEW `${{ secrets.* }}` reference
      // needs secret access, and a kept stored secret may not travel to a
      // changed destination.
      assertConfigSecretReferencesAllowed({
        user: context.user,
        previous: stored,
        next: { config: input.config, collectors: input.collectors },
      });
      if (stored) {
        assertDestinationSecretsAllowed({
          user: context.user,
          strategySchema: registry.getStrategy(input.strategyId)?.config.schema,
          storedConfig: stored.config,
          incomingConfig: input.config,
          storedCollectors: stored.collectors,
          incomingCollectors: input.collectors,
          getCollectorSchema: (collectorId) =>
            collectorRegistry.getCollector(collectorId)?.collector.config
              .schema,
        });
      }
      const restored = input.existingConfigurationId
        ? await service.restoreSecretsForValidation({
            existingConfigurationId: input.existingConfigurationId,
            strategyId: input.strategyId,
            config: input.config,
            collectors: input.collectors,
          })
        : { config: input.config, collectors: input.collectors };

      // A test skips the rules the user has not finished yet (an "Add group"
      // rule waiting for a picked value) instead of refusing the whole draft
      // (UX re-check N4). Saving still requires them.
      const collectorLabel = (entry: CollectorConfigEntry) => {
        const label = opts.collectorRegistry.getCollector(entry.collectorId)?.collector.label;
        return label === undefined ? entry.collectorId : resolveText(label);
      };
      // Rules the editor got cut and did not touch are tested as they are
      // stored, like a scheduled run.
      const collectors =
        carryLegacyRules({
          collectors: restored.collectors ?? [],
          stored: stored?.collectors,
        }) ?? [];
      const testable = draftForTest({
        collectors: collectors.filter((entry) => !keptRulesOf({ entry, stored: stored?.collectors })),
        collectorLabel,
      });
      const testableById = new Map(testable.collectors.map((entry) => [entry.id, entry]));
      const merged = {
        config: restored.config,
        collectors: applyUpToStep({
          collectors: collectors.map((entry) => testableById.get(entry.id) ?? entry),
          upToStep: input.upToStep,
          collectorRegistry: opts.collectorRegistry,
        }),
      };

      // Validate the rest of the draft like a save would, and report every
      // issue in words.
      const issues = await collectConfigurationIssues({
        input: {
          name: stored?.name ?? "Draft check",
          strategyId: input.strategyId,
          intervalSeconds: stored?.intervalSeconds ?? 60,
          config: merged.config,
          collectors: merged.collectors,
        },
        stored,
        registry: opts.registry,
        collectorRegistry: opts.collectorRegistry,
      });
      if (issues.length > 0) {
        throw new ORPCError("BAD_REQUEST", {
          message: `Fix the check before testing: ${issues
            .map((issue) =>
              describeDraftIssue({ issue, collectors: merged.collectors, collectorLabel }),
            )
            .join("; ")}`,
          data: { issues },
        });
      }

      // Run context: the system's name + metadata and the environment's
      // fields, exactly what a scheduled run of this system would see.
      if (input.environmentId && !input.systemId) {
        throw new ORPCError("BAD_REQUEST", {
          message: "Pick a system to test an environment.",
        });
      }
      let system:
        | { id: string; name: string; metadata: Record<string, unknown> }
        | undefined;
      if (input.systemId) {
        const found = await catalogClient.getSystem({
          systemId: input.systemId,
        });
        if (!found) throw notFound({ what: "System" });
        system = {
          id: found.id,
          name: found.name,
          metadata: found.metadata ?? {},
        };
      }
      let environment;
      if (input.systemId && input.environmentId) {
        const membership = await catalogClient.resolveSystemEnvironments({
          systemId: input.systemId,
        });
        [environment] = resolveEffectiveEnvironments({
          environmentIds: [input.environmentId],
          membership,
        });
        if (!environment) {
          throw new ORPCError("BAD_REQUEST", {
            message: "That environment is not one of the system's environments.",
          });
        }
      }

      await assertSatellitesCanRun({
        strategyId: input.strategyId,
        satelliteIds: input.satelliteId ? [input.satelliteId] : undefined,
        readSatellites: opts.readSatellites,
      });
      try {
        return await runTestNow({
          draft: {
            strategyId: input.strategyId,
            config: merged.config,
            collectors: merged.collectors ?? [],
            existingConfigurationId: input.existingConfigurationId,
            configurationName: stored?.name,
            system,
            environment,
            satelliteId: input.satelliteId,
          },
          deps: {
            ...opts.testNow.deps,
            registry: opts.registry,
            collectorRegistry: opts.collectorRegistry,
            logger,
          },
        });
      } catch (error) {
        if (error instanceof TestNowRequestError) {
          throw new ORPCError("BAD_REQUEST", { message: error.message });
        }
        throw error;
      }
    }),

    getRunCaptures: os.getRunCaptures.handler(async ({ input, context }) =>
      // Same handler-enforced rule as getRunById (run-read-access.ts).
      readAuthorizedRun({
        runId: input.runId,
        getRun: (runId) => service.getRunById({ runId }),
        canRead: (scope) =>
          canReadRunScope({ auth: context.auth, user: context.user, ...scope }),
        read: (run) => service.getRunCaptures({ runId: run.id }),
      }),
    ),

    getAggregatedHistory: os.getAggregatedHistory.handler(async ({ input, context }) => {
      // The middleware authorized the system; the ONE status-run row rule
      // (status-run-scope.ts, as for getHistory) decides the slice, so a
      // team-private configuration additionally needs a grant.
      const scope = decideStatusRunScope(
        await resolveStatusRunFacts({
          auth: context.auth,
          user: context.user,
          requestedSystemId: input.systemId,
          candidateSystemIds: [input.systemId],
          candidateConfigurationIds: [input.configurationId],
        }),
      );
      if (
        !statusRunScopeAllows({
          scope,
          systemId: input.systemId,
          configurationId: input.configurationId,
        })
      ) {
        throw new ORPCError("FORBIDDEN", {
          message: "Access denied to this health check's history",
        });
      }
      return service.getAggregatedHistory(input, {
        includeAggregatedResult: false,
      });
    }),

    getDetailedAggregatedHistory: os.getDetailedAggregatedHistory.handler(
      async ({ input, context }) => {
        // Authorized on the (configurationId, systemId) input pair - exactly
        // the slice returned. See the contract doc / history-access.ts.
        const allowed = await canReadRunScope({
          auth: context.auth,
          user: context.user,
          configurationId: input.configurationId,
          systemId: input.systemId,
        });
        if (!allowed) {
          throw new ORPCError("FORBIDDEN", {
            message:
              "Detailed run data requires health check manage access (globally, or via a team grant on this configuration or system)",
          });
        }
        return service.getAggregatedHistory(input, {
          includeAggregatedResult: true,
        });
      },
    ),
    getSystemHealthStatus: os.getSystemHealthStatus.handler(
      async ({ input, context }) => {
        // The cache holds the RAW (pre-override) status; incident overrides are
        // folded downstream (always live) so an override lifts the instant its
        // incident resolves. See ./cache.ts for the key/TTL/invalidation contract.
        const base = await cache.read(input.systemId);
        const folded = await foldIncidentOverrides({
          [input.systemId]: base,
        });
        const status = folded[input.systemId]!;
        const isVisible = await checkVisibility({
          context,
          ids: status.checkStatuses.map((check) => check.configurationId),
        });
        return {
          ...status,
          checkStatuses: status.checkStatuses.filter((check) =>
            isVisible(check.configurationId),
          ),
        };
      },
    ),

    getBulkSystemHealthStatus: os.getBulkSystemHealthStatus.handler(
      async ({ input, context }) => {
        // Per-entity caching: each system's status is cached individually
        // and invalidated by id on mutations, so dashboards with overlapping
        // (but non-identical) system sets share cache entries.
        const statuses = await cache.readBulk(
          input.systemIds,
          input.environmentId,
        );
        const folded = await foldIncidentOverrides(statuses);
        const isVisible = await checkVisibility({
          context,
          ids: Object.values(folded).flatMap((entry) =>
            entry.checkStatuses.map((check) => check.configurationId),
          ),
        });
        return {
          statuses: Object.fromEntries(
            Object.entries(folded).map(([systemId, entry]) => [
              systemId,
              {
                ...entry,
                checkStatuses: entry.checkStatuses.filter((check) =>
                  isVisible(check.configurationId),
                ),
              },
            ]),
          ),
        };
      },
    ),

    getBulkSystemHeartbeat: os.getBulkSystemHeartbeat.handler(
      async ({ input }) => {
        const reader = opts.heartbeatReader;
        if (!reader) return { heartbeats: {} };
        return { heartbeats: await reader.read(input) };
      },
    ),

    getBulkSystemHealthMatrix: os.getBulkSystemHealthMatrix.handler(
      async ({ input, context }) => {
        const matrix = await cache.readMatrix(input.systemIds);

        // Fold active incident overrides into each system's OVERALL rollup, so
        // an incident-forced status still propagates through dependencies (as
        // it does via getBulkSystemHealthStatus). Per-environment slices track
        // health-check status only - incidents force whole-system health, which
        // any-environment (env=null) dependency cells read from this rollup.
        const overallOnly: Record<string, SystemHealthStatusResponse> = {};
        for (const [systemId, m] of Object.entries(matrix)) {
          overallOnly[systemId] = {
            status: m.status,
            evaluatedAt: new Date(),
            checkStatuses: m.checkStatuses,
          };
        }
        const folded = await foldIncidentOverrides(overallOnly);

        // The overall AND every per-environment slice carry per-check entries;
        // narrow them all with ONE batched verdict.
        const isVisible = await checkVisibility({
          context,
          ids: Object.values(matrix).flatMap((m) =>
            [m.checkStatuses, ...Object.values(m.environments).map((e) => e.checkStatuses)]
              .flat()
              .map((check) => check.configurationId),
          ),
        });
        const keepVisible = <T extends { configurationId: string }>(checks: T[]) =>
          checks.filter((check) => isVisible(check.configurationId));

        const statuses: Record<string, (typeof matrix)[string]> = {};
        for (const [systemId, m] of Object.entries(matrix)) {
          statuses[systemId] = {
            status: folded[systemId]?.status ?? m.status,
            checkStatuses: keepVisible(m.checkStatuses),
            environments: Object.fromEntries(
              Object.entries(m.environments).map(([environmentId, slice]) => [
                environmentId,
                { ...slice, checkStatuses: keepVisible(slice.checkStatuses) },
              ]),
            ),
          };
        }
        return { statuses };
      },
    ),

    getSystemHealthOverview: os.getSystemHealthOverview.handler(
      async ({ input, context }) => {
        const overview = await service.getSystemHealthOverview(input.systemId);
        const isVisible = await checkVisibility({
          context,
          ids: overview.checks.map((check) => check.configurationId),
        });
        return {
          ...overview,
          checks: overview.checks.filter((check) =>
            isVisible(check.configurationId),
          ),
        };
      },
    ),

    getHealthState: os.getHealthState.handler(async ({ input }) => {
      return service.getHealthState({
        systemId: input.systemId,
        configurationId: input.configurationId,
        transitionWindowMinutes: input.transitionWindowMinutes,
        maintenanceClient,
        logger,
      });
    }),

    getBulkHealthState: os.getBulkHealthState.handler(async ({ input }) => {
      const states = await service.getBulkHealthState({
        systemIds: input.systemIds,
        transitionWindowMinutes: input.transitionWindowMinutes,
        maintenanceClient,
        logger,
      });
      return { states };
    }),

    // ========================================================================
    // SERVICE INTERFACE (S2S — satellite-backend)
    // ========================================================================

    getRunsForAnalysis: os.getRunsForAnalysis.handler(
      async ({ input }) => {
        return service.getRunsForAnalysis(input);
      },
    ),
  });
};
