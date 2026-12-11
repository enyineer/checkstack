import type { HeartbeatReader } from "./heartbeat";
import { ORPCError } from "@orpc/server";
import {
  toJsonSchema,
  readScopeOf,
  type RpcContext,
  type HealthCheckRegistry,
  type SafeDatabase,
  type CollectorRegistry,
  type SettingsService,
  implementContract,
  notFound,
} from "@checkstack/backend-api";
import {
  healthCheckContract,
  HEALTHCHECK_CONFIG_CHANGED,
} from "@checkstack/healthcheck-common";
import type { StrategyCategory } from "@checkstack/healthcheck-common";
import { type SignalService } from "@checkstack/signal-common";
import {
  buildConfigDiff,
  describeActor,
  MAX_CHANGE_ENTRIES,
  recordConfigChange,
} from "./config-change-log";
import { buildSecretChanges } from "./config-secret-diff";
import type { ConfigChangeAction, ConfigChangeEntry } from "./schema";
import {
  resolveResolutionRootFromStore,
  resolveScriptPackagesDir,
} from "@checkstack/script-packages-backend";
import { HealthCheckService } from "./service";
import { runWithDuplicateGuard } from "./duplicate-guard";
import type { HealthCheckSecretsDeps } from "./config-secrets";
import {
  canReadRunScope,
  hasGlobalHistoryAccess,
  listManageableSystemIds,
  listTeamManageableConfigurationIds,
  resolveHistoryScope,
} from "./history-access";
import { withConfigurationNames } from "./run-names";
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
import { assertConfigSecretReferencesAllowed } from "./secret-reference-access";
import { assertDestinationSecretsAllowed } from "./destination-secret-access";
import {
  resolveStatusRunFilterForCaller,
  type StatusRunFilter,
} from "./status-run-access";
import { runCollectorScriptTest } from "./collector-script-test";
import { healthCheckHooks } from "./hooks";
import {
  rateLimitKeyOf,
  runTestNow,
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
  type InferClient,
} from "@checkstack/common";
import { CatalogApi } from "@checkstack/catalog-common";
import { MaintenanceApi } from "@checkstack/maintenance-common";
import type { EmitHookFn, Logger } from "@checkstack/backend-api";
import type { HealthCheckCache } from "./cache";
import {
  applySystemHealthOverrides,
  type SystemHealthOverrideReader,
} from "./system-health-override";
import type { SystemHealthStatusResponse } from "@checkstack/healthcheck-common";

/**
 * Creates the healthcheck router using contract-based implementation.
 *
 * Auth and access rules are automatically enforced via autoAuthMiddleware
 * based on the contract's meta.userType and meta.access.
 */

export const createHealthCheckRouter = (opts: {
  database: SafeDatabase<typeof schema>;
  /** Bulk heartbeat reads (shared-cache backed). Optional so tests can omit it. */
  heartbeatReader?: HeartbeatReader;
  registry: HealthCheckRegistry;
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
  const service = new HealthCheckService(
    database,
    registry,
    collectorRegistry,
    settings,
    catalogClient,
    opts.configSecrets,
  );

  /**
   * Append a health-check change-log row (system hub "recent changes").
   * Best-effort: a failed log write is reported and never fails the mutation.
   */
  const logConfigChange = async ({
    user,
    configurationId,
    configurationName,
    systemId,
    action,
    changes,
  }: {
    user: RpcContext["user"];
    configurationId: string;
    configurationName?: string;
    systemId?: string;
    action: ConfigChangeAction;
    changes?: ConfigChangeEntry[];
  }) => {
    const stored = configurationName
      ? undefined
      : await service.getConfiguration(configurationId);
    const name = configurationName ?? stored?.name ?? configurationId;
    await recordConfigChange({
      db: database,
      record: {
        configurationId,
        configurationName: name,
        systemId,
        action,
        source: "api",
        actor: describeActor({ user, source: "api" }),
        changes,
      },
      onError: (error) =>
        logger.warn(
          `Failed to record health check change log for ${configurationId}: ${extractErrorMessage(error, "unknown")}`,
        ),
    });
  };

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
   * Run `write` after the collector duplicate guard (CONFLICT on a duplicate),
   * atomically under advisory locks. Shared with the GitOps reconciler via
   * `runWithDuplicateGuard`.
   */
  const guardedByDuplicateCheck = async <T,>({
    strategyConfig,
    collectors,
    existingConfigurationId,
    write,
  }: {
    strategyConfig: Record<string, unknown>;
    collectors:
      | ReadonlyArray<{
          id?: string;
          collectorId: string;
          config: Record<string, unknown>;
        }>
      | undefined;
    existingConfigurationId?: string;
    write: () => Promise<T>;
  }): Promise<T> =>
    runWithDuplicateGuard({
      database,
      collectorRegistry,
      strategyConfig,
      collectors,
      existingConfigurationId,
      write,
    });

  /**
   * Fire the `healthcheck.config.changed` signal so every client's
   * `[[healthcheck]]` cache refreshes after a config/assignment write (the
   * executor's run/status signals only fire once a check actually runs).
   * Best-effort: a signal failure must never fail the mutation.
   */
  const broadcastConfigChanged = async (payload: {
    entity: "configuration" | "assignment";
    action: "created" | "updated" | "deleted";
    configurationId?: string;
    systemId?: string;
  }) => {
    try {
      await signalService?.broadcast(HEALTHCHECK_CONFIG_CHANGED, payload);
    } catch (error) {
      logger.warn(
        `Failed to broadcast healthcheck.config.changed signal: ${extractErrorMessage(error, "unknown")}`,
      );
    }
  };

  /**
   * Post-assignment side effects shared by `associateSystem` and
   * `createAndAssign`: invalidate the system cache, schedule the first run when
   * the assignment is enabled, and emit the `assignmentChanged` hook. Kept in
   * one place so both entry points stay in lock-step and an enabled assignment
   * always starts running immediately.
   */
  const scheduleAndNotifyAssignment = async (args: {
    systemId: string;
    configurationId: string;
    enabled: boolean;
    queueManager: RpcContext["queueManager"];
  }) => {
    await cache.invalidateSystem(args.systemId);

    // If enabling the health check, reconcile this system's per-env recurring
    // jobs immediately so it starts probing right away. A system-scoped
    // reconcile only adds/updates (no orphan cleanup), so it needs no lock.
    if (args.enabled) {
      const { reconcileHealthCheckJobs } = await import("./schedule-reconciler");
      await reconcileHealthCheckJobs({
        db: database,
        queueManager: args.queueManager,
        catalogClient,
        logger,
        systemId: args.systemId,
      });
    }

    // Recompute the rollup `health` entity for this system NOW. Changing an
    // assignment's environment set can make a previously-effective env slice
    // orphaned (env disabled/removed from `environmentIds`): that slice stops
    // producing runs, so NO per-env health-change event will ever fire for it,
    // and the event-driven rollup consumer would never recompute the disabled
    // env's last (unhealthy) status away. `getSystemHealthStatus` now excludes
    // non-effective slices, so this recompute promptly drops the stale slice
    // from the persisted entity - closing any SLO downtime it was holding open
    // and clearing the badge - instead of waiting for its runs to age out of
    // the window. Best-effort: a recompute failure is logged inside the helper
    // and never breaks the mutation (the live RPC reads are already correct).
    if (recomputeSystemRollupHealth) {
      try {
        await recomputeSystemRollupHealth(args.systemId);
      } catch (error) {
        logger.warn(
          `Failed to recompute rollup health after assignment change for system ${args.systemId}: ${extractErrorMessage(error, "unknown")}`,
        );
      }
    }

    // Notify subscribers (e.g., satellite-backend) that assignments changed.
    const emitHook = getEmitHook();
    if (emitHook) {
      await emitHook(healthCheckHooks.assignmentChanged, {
        systemId: args.systemId,
        configurationId: args.configurationId,
      });
    }

    // Refresh every client's Health Checks / assignment views.
    await broadcastConfigChanged({
      entity: "assignment",
      action: "updated",
      configurationId: args.configurationId,
      systemId: args.systemId,
    });
  };

  /**
   * Visibility filter for the public status run reads: the candidate ids are
   * the requested system/configuration, or every one when the read is
   * cross-cutting.
   */
  const resolveStatusRunScope = async ({
    context,
    systemId,
    configurationId,
  }: {
    context: RpcContext;
    systemId: string | undefined;
    configurationId: string | undefined;
  }): Promise<StatusRunFilter> => {
    if (context.user?.type === "service") return {};
    const [candidateSystemIds, candidateConfigurationIds] = await Promise.all([
      systemId ? [systemId] : service.getRunSystemIds(),
      configurationId ? [configurationId] : service.getConfigurationIds(),
    ]);
    return resolveStatusRunFilterForCaller({
      auth: context.auth,
      user: context.user,
      candidateSystemIds,
      candidateConfigurationIds,
    });
  };

  return os.router({
    getStrategies: os.getStrategies.handler(async ({ context }) => {
      return context.healthCheckRegistry.getStrategiesWithMeta().map((r) => ({
        id: r.qualifiedId, // Return fully qualified ID
        displayName: resolveText(r.strategy.label),
        description: resolveOptionalText(r.strategy.description),
        icon: r.strategy.icon,
        category: (r.strategy.category ?? "other") as StrategyCategory,
        templates: r.strategy.templates?.map((template) => ({
          id: template.id,
          label: resolveText(template.label),
          description: resolveOptionalText(template.description),
          icon: template.icon,
          featured: template.featured,
          config: template.config,
          collectors: template.collectors.map((collector) => ({
            collectorId: collector.collectorId,
            config: collector.config,
          })),
        })),
        setupInstructions: r.strategy.setupInstructions,
        configSchema: toJsonSchema(r.strategy.config.schema),
        resultSchema: r.strategy.result
          ? toJsonSchemaWithChartMeta(r.strategy.result.schema)
          : undefined,
        aggregatedResultSchema: toJsonSchemaWithChartMeta(
          r.strategy.aggregatedResult.schema,
        ),
      }));
    }),

    getCollectors: os.getCollectors.handler(async ({ input, context }) => {
      // Get strategy to verify it exists
      const strategy = context.healthCheckRegistry.getStrategy(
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
        context.collectorRegistry.getCollectorsForPlugin({
          pluginId,
        });

      return registeredCollectors.map(({ qualifiedId, collector }) => ({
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
      }));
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
        // An unauthorized caller gets the same `undefined` as a missing id,
        // so configuration ids don't leak existence. Fail-closed via
        // assignment-access.ts.
        const configuration = await service.getConfigurationRedacted(input.id);
        if (!configuration) return;
        const allowed = await canReadConfigurationScope({
          auth: context.auth,
          user: context.user,
          configurationId: input.id,
          getAssignedSystemIds: () => service.getAssignedSystemIds(input.id),
        });
        if (!allowed) return;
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
        const created = await guardedByDuplicateCheck({
          strategyConfig: input.config,
          collectors: input.collectors,
          write: () => service.createConfiguration(input),
        });
        await logConfigChange({
          user: context.user,
          configurationId: created.id,
          configurationName: created.name,
          action: "created",
        });
        // A new configuration could be associated with any system later; the
        // safe move is to drop every per-system status cache so the next read
        // recomputes from fresh DB state.
        await cache.invalidateAllSystems();
        await broadcastConfigChanged({
          entity: "configuration",
          action: "created",
          configurationId: created.id,
        });
        // The response goes back to the editor: keep it redacted like reads.
        return service.redactConfiguration(created);
      },
    ),

    validateConfiguration: os.validateConfiguration.handler(
      async ({ input, context }) => {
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
        const errors = await collectConfigurationIssues({
          input: toValidate,
          registry: context.healthCheckRegistry,
          collectorRegistry: context.collectorRegistry,
        });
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
        // A changed strategy config or collector list is re-checked against
        // the other checks (never against itself); an edit that touches
        // neither cannot create a duplicate.
        const result =
          stored && (input.body.config || input.body.collectors)
            ? await guardedByDuplicateCheck({
                strategyConfig: input.body.config ?? stored.config,
                collectors: input.body.collectors ?? stored.collectors,
                existingConfigurationId: input.id,
                write: () =>
                  service.updateConfigurationDetailed(input.id, input.body),
              })
            : await service.updateConfigurationDetailed(input.id, input.body);
        if (!result) {
          throw notFound("Configuration");
        }
        const config = result.configuration;
        // Diff the REDACTED before/after so no secret value enters the log.
        const redactedAfter = service.redactConfiguration(config);
        await logConfigChange({
          user: context.user,
          configurationId: config.id,
          configurationName: config.name,
          action: "updated",
          changes: stored
            ? [
                ...buildConfigDiff({
                  before: service.redactConfiguration(stored),
                  after: redactedAfter,
                }),
                // Secret-only edits: reference NAMES and "inline secret
                // updated" markers, never a value (see config-secret-diff.ts).
                ...(await buildSecretChanges({
                  strategySchema: registry.getStrategy(config.strategyId)
                    ?.config.schema,
                  getCollectorSchema: (collectorId) =>
                    collectorRegistry.getCollector(collectorId)?.collector
                      .config.schema,
                  before: stored,
                  after: config,
                  incoming: {
                    config: input.body.config,
                    collectors: input.body.collectors,
                  },
                })),
              ].slice(0, MAX_CHANGE_ENTRIES)
            : [],
        });
        // Configuration update affects every system that has it associated.
        await cache.invalidateAllSystems();
        await broadcastConfigChanged({
          entity: "configuration",
          action: "updated",
          configurationId: config.id,
        });
        // Changed check-level defaults rewrote the inheriting assignments:
        // run the same per-system side effects an assignment write runs
        // (reschedule, status recompute, satellite resync, client refresh).
        for (const rewrite of result.propagation.rewrites) {
          await scheduleAndNotifyAssignment({
            systemId: rewrite.systemId,
            configurationId: config.id,
            enabled: rewrite.enabled,
            queueManager: context.queueManager,
          });
        }
        // The response goes back to the editor: keep it redacted like reads.
        return redactedAfter;
      },
    ),

    deleteConfiguration: os.deleteConfiguration.handler(
      async ({ input, context }) => {
      const existing = await service.getConfiguration(input.id);
      await service.deleteConfiguration(input.id);
      if (existing) {
        await logConfigChange({
          user: context.user,
          configurationId: input.id,
          configurationName: existing.name,
          action: "deleted",
        });
      }
      await cache.invalidateAllSystems();
      await broadcastConfigChanged({
        entity: "configuration",
        action: "deleted",
        configurationId: input.id,
      });
    },
    ),

    pauseConfiguration: os.pauseConfiguration.handler(async ({ input, context }) => {
      await service.pauseConfiguration(input.id);
      await logConfigChange({
        user: context.user,
        configurationId: input.id,
        action: "paused",
      });
      await cache.invalidateAllSystems();
      await broadcastConfigChanged({
        entity: "configuration",
        action: "updated",
        configurationId: input.id,
      });

      // Recompute the rollup `health` entity for every system this config
      // is assigned to (enabled assignments only). Because
      // `getSystemHealthStatus` now excludes paused configs, the recomputed
      // rollup may transition degraded → healthy, which emits the
      // `HEALTH_ENTITY_KIND` "recovered" edge the SLO engine consumes to
      // close any open downtime event attributed to this check. If the
      // system stays degraded (other failing checks), no edge fires and
      // the open event correctly persists. Best-effort: a recompute
      // failure is logged inside the helper and never breaks the RPC.
      if (recomputeSystemRollupHealth) {
        try {
          const systemIds =
            await service.getSystemIdsForConfiguration(input.id);
          await Promise.all(
            systemIds.map((systemId) =>
              recomputeSystemRollupHealth(systemId),
            ),
          );
        } catch (error) {
          logger.warn(
            `Failed to recompute rollup health after pausing config ${input.id}: ${extractErrorMessage(error, "unknown")}`,
          );
        }
      }
    }),

    resumeConfiguration: os.resumeConfiguration.handler(async ({ input, context }) => {
      await service.resumeConfiguration(input.id);
      await logConfigChange({
        user: context.user,
        configurationId: input.id,
        action: "resumed",
      });
      await cache.invalidateAllSystems();
      await broadcastConfigChanged({
        entity: "configuration",
        action: "updated",
        configurationId: input.id,
      });
      // Intentionally NO rollup recompute on resume. The check's last
      // in-window run may have been failing, but we don't know whether the
      // underlying condition is still present — only a fresh run can tell.
      // Recomputing now would open a new SLO downtime event based on stale
      // data and then potentially close it on the next successful run,
      // fabricating a brief false-positive downtime. Instead, let the
      // recurring job's next tick drive any degraded transition: if the
      // check still fails, the new unhealthy run recomputes the rollup and
      // the SLO engine opens a fresh downtime event (the previous event was
      // closed on pause, so the idempotent guard in `handleSystemDown`
      // doesn't suppress it). If the check now passes, no event opens.
    }),

    getSystemConfigurations: os.getSystemConfigurations.handler(
      async ({ input }) => {
        // Redacted like every other UI config read - x-secret fields stripped.
        return service.getSystemConfigurationsRedacted(input.systemId);
      },
    ),

    getSystemAssociations: os.getSystemAssociations.handler(
      async ({ input }) => {
        return service.getSystemAssociations(input.systemId);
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
          logger,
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
      await service.associateSystem({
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
      });
      await logConfigChange({
        user,
        configurationId,
        systemId: input.systemId,
        action: alreadyAssociated ? "updated" : "assigned",
      });
      await scheduleAndNotifyAssignment({
        systemId: input.systemId,
        configurationId: input.body.configurationId,
        enabled: input.body.enabled,
        queueManager: context.queueManager,
      });
    }),

    createAndAssign: os.createAndAssign.handler(async ({ input, context }) => {
      assertConfigSecretReferencesAllowed({
        user: context.user,
        previous: undefined,
        next: input.configuration,
      });
      // Atomic create + assign in one transaction so the common 1-1 case can
      // never leave a dormant, unassigned check.
      const configuration = await guardedByDuplicateCheck({
        strategyConfig: input.configuration.config,
        collectors: input.configuration.collectors,
        write: () =>
          service.createAndAssign({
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
          }),
      });
      await logConfigChange({
        user: context.user,
        configurationId: configuration.id,
        configurationName: configuration.name,
        action: "created",
      });
      await logConfigChange({
        user: context.user,
        configurationId: configuration.id,
        configurationName: configuration.name,
        systemId: input.systemId,
        action: "assigned",
      });
      await scheduleAndNotifyAssignment({
        systemId: input.systemId,
        configurationId: configuration.id,
        enabled: input.enabled,
        queueManager: context.queueManager,
      });
      // The response goes back to the caller (wizard / AI tool): redact it
      // like every other config read/write response.
      return service.redactConfiguration(configuration);
    }),

    disassociateSystem: os.disassociateSystem.handler(async ({ input, context }) => {
      await service.disassociateSystem(input.systemId, input.configurationId);
      await logConfigChange({
        user: context.user,
        configurationId: input.configurationId,
        systemId: input.systemId,
        action: "unassigned",
      });
      await cache.invalidateSystem(input.systemId);

      // Notify subscribers that assignments changed
      const emitHook = getEmitHook();
      if (emitHook) {
        await emitHook(healthCheckHooks.assignmentChanged, {
          systemId: input.systemId,
          configurationId: input.configurationId,
        });
      }

      await broadcastConfigChanged({
        entity: "assignment",
        action: "deleted",
        configurationId: input.configurationId,
        systemId: input.systemId,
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
      // Public status read, but runs of TEAM-PRIVATE systems/configurations
      // the caller cannot see are filtered out (status-run-access.ts).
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

    getBulkRunStats: os.getBulkRunStats.handler(async ({ input }) => {
      return { stats: await service.getBulkRunStats(input) };
    }),

    getSystemCheckHeartbeats: os.getSystemCheckHeartbeats.handler(
      async ({ input }) => {
        return { checks: await service.getSystemCheckHeartbeats(input) };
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
        // Name each run's check, so the run list never shows a raw id.
        const names = await service.getConfigurationNames({
          ids: page.runs.map((run) => run.configurationId),
        });
        return {
          ...page,
          runs: withConfigurationNames({ runs: page.runs, names }),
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
        read: (run) => run,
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
        now: Date.now(),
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
        throw notFound("Configuration");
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
      const merged = input.existingConfigurationId
        ? await service.restoreSecretsForValidation({
            existingConfigurationId: input.existingConfigurationId,
            strategyId: input.strategyId,
            config: input.config,
            collectors: input.collectors,
          })
        : { config: input.config, collectors: input.collectors };

      // Validate the WHOLE draft like a save would, and report every issue.
      const issues = await collectConfigurationIssues({
        input: {
          name: stored?.name ?? "Draft check",
          strategyId: input.strategyId,
          intervalSeconds: stored?.intervalSeconds ?? 60,
          config: merged.config,
          collectors: merged.collectors,
        },
        registry: context.healthCheckRegistry,
        collectorRegistry: context.collectorRegistry,
      });
      if (issues.length > 0) {
        throw new ORPCError("BAD_REQUEST", {
          message: `The draft is not valid: ${issues
            .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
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
        if (!found) throw notFound("System");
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
            registry: context.healthCheckRegistry,
            collectorRegistry: context.collectorRegistry,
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

    getAggregatedHistory: os.getAggregatedHistory.handler(async ({ input }) => {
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
      async ({ input }) => {
        // The cache holds the RAW (pre-override) status; incident overrides are
        // folded downstream (always live) so an override lifts the instant its
        // incident resolves. See ./cache.ts for the key/TTL/invalidation contract.
        const base = await cache.read(input.systemId);
        const folded = await foldIncidentOverrides({
          [input.systemId]: base,
        });
        return folded[input.systemId]!;
      },
    ),

    getBulkSystemHealthStatus: os.getBulkSystemHealthStatus.handler(
      async ({ input }) => {
        // Per-entity caching: each system's status is cached individually
        // and invalidated by id on mutations, so dashboards with overlapping
        // (but non-identical) system sets share cache entries.
        const statuses = await cache.readBulk(
          input.systemIds,
          input.environmentId,
        );
        return { statuses: await foldIncidentOverrides(statuses) };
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
      async ({ input }) => {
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

        const statuses: Record<string, (typeof matrix)[string]> = {};
        for (const [systemId, m] of Object.entries(matrix)) {
          statuses[systemId] = {
            status: folded[systemId]?.status ?? m.status,
            checkStatuses: m.checkStatuses,
            environments: m.environments,
          };
        }
        return { statuses };
      },
    ),

    getSystemHealthOverview: os.getSystemHealthOverview.handler(
      async ({ input }) => {
        return service.getSystemHealthOverview(input.systemId);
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
