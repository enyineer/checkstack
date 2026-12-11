import { z } from "zod";
import type {
  EntityKindDefinition,
  EntityKindExtensionDefinition,
  EntityKindRegistry,
  ReconcileContext,
} from "@checkstack/gitops-common";
import {
  CHECKSTACK_API_VERSION,
  entityRefTo,
  toGitOpsSpec,
  readLenient,
  readLenientArray,
  readLenientRecord,
} from "@checkstack/gitops-common";
import type {
  HealthCheckRegistry,
  CollectorRegistry,
} from "@checkstack/backend-api";
import {
  AssignmentDefaultsSchema,
  CollectorAssertionsSchema,
  CollectorConfigEntrySchema,
  CreateHealthCheckConfigurationSchema,
  healthCheckAccess,
  NotificationPolicySchema,
  RecoverySecondsSchema,
  type InheritableAssignmentField,
} from "@checkstack/healthcheck-common";
import { HealthCheckService } from "./service";
import type { HealthCheckCache } from "./cache";
import { validateVersionedConfigStrict } from "./validate-configuration";
import { AssertionSetInputSchema, operatorsForKind } from "@checkstack/common";
import type { QueueManager } from "@checkstack/queue-api";
import type { EmitHookFn, SafeDatabase } from "@checkstack/backend-api";
import { healthCheckHooks } from "./hooks";
import type { PropagationRewrite } from "./assignment-inheritance";
import {
  resolveOptionalText,
  resolveText,
  type InferClient,
} from "@checkstack/common";
import type { CatalogApi } from "@checkstack/catalog-common";
import type * as schema from "./schema";
import { reconcileHealthCheckJobs } from "./schedule-reconciler";
import {
  buildConfigDiff,
  MAX_CHANGE_ENTRIES,
  recordConfigChange,
  type ConfigChangeRecord,
} from "./config-change-log";
import { buildSecretChanges } from "./config-secret-diff";
import { runWithDuplicateGuard } from "./duplicate-guard";
import {
  healthcheckKindDocs,
  systemHealthchecksExtensionDocs,
} from "./healthcheck-gitops-docs";
import { collectConfigurationIssues } from "./validate-configuration";

/**
 * Lazy accessor functions — populated during init(), consumed during reconcile.
 * Safe because reconcile only runs during sync (afterPluginsReady), by which
 * point init() has completed.
 */
/** Append a GitOps-sourced change-log row (best-effort, see config-change-log). */
async function logGitOpsChange({
  deps,
  record,
  logger,
}: {
  deps: HealthcheckGitOpsKindsDeps;
  record: Omit<ConfigChangeRecord, "source" | "actor">;
  logger: ReconcileContext["logger"];
}): Promise<void> {
  await recordConfigChange({
    db: deps.getDb(),
    record: { ...record, source: "gitops", actor: "GitOps" },
    onError: (error) =>
      logger.warn(
        `GitOps: failed to record health check change log for ${record.configurationId}: ${String(error)}`,
      ),
  });
}

interface HealthcheckGitOpsKindsDeps {
  createService: () => HealthCheckService;
  getHealthCheckRegistry: () => HealthCheckRegistry;
  getCollectorRegistry: () => CollectorRegistry;
  getQueueManager: () => QueueManager;
  getDb: () => SafeDatabase<typeof schema>;
  getCatalogClient: () => InferClient<typeof CatalogApi>;
  /**
   * Lazy accessor for the system-health status cache. GitOps writes configs /
   * associations directly on the service (not through the router), so they MUST
   * invalidate the cache themselves — otherwise a `git push` that changes a
   * system's derived status leaves every pod serving the stale cached value
   * until its 15s TTL. Mirrors the router's config-mutation invalidation. May be
   * `undefined` before init completes (reconcile only runs post-init).
   */
  getCache: () => HealthCheckCache | undefined;
  /**
   * Lazy accessor for the hook emitter (available from afterPluginsReady).
   * Used to emit `assignmentChanged` when a change of a check's
   * `assignmentDefaults` rewrote inheriting assignments, so satellites resync.
   * Optional: absent in docs/tests, where nothing is emitted.
   */
  getEmitHook?: () => EmitHookFn | undefined;
}

/**
 * Per-system side effects of assignment rows a defaults change rewrote:
 * reschedule the system's per-environment jobs, drop its cached status and
 * tell subscribers (satellites) the assignment changed. Mirrors the router's
 * `scheduleAndNotifyAssignment`.
 */
async function applyRewrittenAssignments({
  deps,
  configurationId,
  rewrites,
  logger,
}: {
  deps: HealthcheckGitOpsKindsDeps;
  configurationId: string;
  rewrites: ReadonlyArray<PropagationRewrite>;
  logger: ReconcileContext["logger"];
}): Promise<void> {
  for (const rewrite of rewrites) {
    if (rewrite.enabled) {
      await reconcileHealthCheckJobs({
        db: deps.getDb(),
        queueManager: deps.getQueueManager(),
        catalogClient: deps.getCatalogClient(),
        logger,
        systemId: rewrite.systemId,
      });
    }
    await deps.getCache()?.invalidateSystem(rewrite.systemId);
    const emitHook = deps.getEmitHook?.();
    if (emitHook) {
      await emitHook(healthCheckHooks.assignmentChanged, {
        systemId: rewrite.systemId,
        configurationId,
      });
    }
  }
}

// ─── Healthcheck Spec Schema ───────────────────────────────────────────────

/**
 * GitOps spec for kind: Healthcheck, DERIVED from the create contract
 * (`CreateHealthCheckConfigurationSchema`, the shape the editor, the API and
 * the AI propose tool share) with `toGitOpsSpec`, so the three cannot drift:
 *
 * - `name` comes from the envelope (`metadata.title` / `metadata.name`),
 * - `strategyId` is authored as `strategy`,
 * - collector entries carry no `id` (the reconcile keeps existing ids by
 *   position), everything else is the contract's collector entry.
 *
 * Strategy `config` values may contain `${{ secrets.NAME }}` templates
 * which are automatically resolved by the reconciliation engine.
 */
export const healthcheckSpec = toGitOpsSpec({
  form: CreateHealthCheckConfigurationSchema,
  omit: ["name"],
  rename: { strategyId: "strategy" },
  override: {
    collectors: z
      .array(CollectorConfigEntrySchema.omit({ id: true }))
      .max(50)
      .optional(),
  },
  describe: {
    strategy:
      "Fully qualified strategy id, <plugin>.<strategy>, for example healthcheck-http.http. The available strategies are listed in the variants of the config field.",
    intervalSeconds: "Seconds between runs (1 second to 30 days).",
    config:
      "Strategy configuration. Its fields depend on the strategy; see the variants of this field. Secret fields take ${{ secrets.NAME }}.",
    collectors: "Collectors that extend the strategy with concrete probes.",
    assignmentDefaults:
      "Settings every system that lists this check uses unless its System entry sets its own: thresholds, recovery time, locations (includeLocal + satelliteIds), environments, notification policy and retention. Omit for the platform defaults. Changing them updates every system that follows them.",
  },
});

const healthcheckSpecSchema = healthcheckSpec.specSchema;

type HealthcheckSpec = z.input<typeof healthcheckSpecSchema>;

// ─── System Extension Schema ───────────────────────────────────────────────

const systemHealthcheckExtensionSchema = z
  .array(
    z.object({
      ref: entityRefTo("Healthcheck").describe(
        "The Healthcheck to assign: { kind: Healthcheck, name: <metadata.name> }.",
      ),
      degradedThreshold: z
        .number()
        .int()
        .min(1)
        .optional()
        .describe("Consecutive failures that make the system degraded (default 2 when only unhealthyThreshold is set). Omit both thresholds to follow the check's assignmentDefaults."),
      unhealthyThreshold: z
        .number()
        .int()
        .min(1)
        .optional()
        .describe("Consecutive failures that make the system unhealthy (default 5 when only degradedThreshold is set). Omit both thresholds to follow the check's assignmentDefaults."),
      recoverySeconds: RecoverySecondsSchema.optional().describe(
        "How long the check must stay healthy before its problem closes, in seconds (60 to 86400). null = Automatic (about two runs, between 2 and 30 minutes). Omit to follow the check's assignmentDefaults.",
      ),
      satelliteIds: z
        .array(z.string())
        .optional()
        .describe("Satellite ids that run the check, in addition to or instead of the server. Omit together with includeLocal to follow the check's assignmentDefaults."),
      includeLocal: z
        .boolean()
        .optional()
        .describe("Also run the check from the Checkstack server (default true when satelliteIds is set). Omit together with satelliteIds to follow the check's assignmentDefaults."),
      /**
       * Per-assignment notification policy. Any field omitted falls
       * back to the platform default (see `DEFAULT_NOTIFICATION_POLICY`).
       * Flapping thresholds moved onto the automation engine's windowed-count
       * gate (the `system_health_changed` trigger's `window` block) and are no
       * longer accepted here.
       */
      notificationPolicy: NotificationPolicySchema.partial()
        .optional()
        .describe("Notification behaviour for this assignment only; omitted fields use the platform default. Omit the whole block to follow the check's assignmentDefaults."),
    }),
  )
  .optional();

type SystemHealthcheckExtension = z.infer<
  typeof systemHealthcheckExtensionSchema
>;

/**
 * The settings of a `System.healthchecks` entry that follow the check's
 * defaults: every setting the YAML omits. The manifest has no environments
 * field, so environments always follow the defaults (as before, when an
 * omitted selector meant every environment). It has no retention field
 * either: retention is set per system in the UI, so a NEW assignment inherits
 * it and an existing one keeps whatever it had (a UI override survives syncs).
 */
export function gitOpsInheritedFields({
  entry,
  previouslyInherited,
}: {
  entry: NonNullable<SystemHealthcheckExtension>[number];
  /** The assignment's current list; undefined when it does not exist yet. */
  previouslyInherited: ReadonlyArray<InheritableAssignmentField> | undefined;
}): InheritableAssignmentField[] {
  const inherit: InheritableAssignmentField[] = [];
  if (entry.degradedThreshold === undefined && entry.unhealthyThreshold === undefined) {
    inherit.push("thresholds");
  }
  if (entry.recoverySeconds === undefined) inherit.push("recovery");
  if (entry.satelliteIds === undefined && entry.includeLocal === undefined) {
    inherit.push("locations");
  }
  inherit.push("environments");
  if (entry.notificationPolicy === undefined) inherit.push("notifications");
  if (!previouslyInherited || previouslyInherited.includes("retention")) {
    inherit.push("retention");
  }
  return inherit;
}

/** One collector entry of a spec `validate` saw, read leniently. */
function readCollectorForValidation(value: unknown) {
  const entry = readLenientRecord(value);
  return {
    collectorId: readLenient({ schema: z.string(), value: entry.collectorId }) ?? "",
    config: readLenientRecord(entry.config),
    assertions: readLenient({
      schema: CollectorAssertionsSchema,
      value: entry.assertions,
    }),
  };
}

// ─── Kind Builder Functions ────────────────────────────────────────────────

/**
 * Build the ``kind: Healthcheck`` definition.
 *
 * Exported for isolated unit testing — the register() phase calls this
 * and passes the result to `kindRegistry.register()`.
 */
export function buildHealthcheckKind(
  deps: HealthcheckGitOpsKindsDeps,
): EntityKindDefinition<HealthcheckSpec> {
  return {
    apiVersion: CHECKSTACK_API_VERSION,
    kind: "Healthcheck",
    specSchema: healthcheckSpecSchema,
    readAccess: healthCheckAccess.configuration.read,
    docs: healthcheckKindDocs,

    // The same deep check the editor and a sync run: the strategy and every
    // collector exist and their configs pass the strict schemas.
    validate: async ({ entity, existingEntityId }) => {
      // May run on a spec the schema already rejected (the validator reports
      // everything at once), so only rely on what is actually present.
      const spec = entity.spec ?? {};
      const strategyId = readLenient({ schema: z.string(), value: spec.strategy });
      if (strategyId === undefined) return [];
      const issues = await collectConfigurationIssues({
        input: {
          name: entity.metadata.title ?? entity.metadata.name,
          strategyId,
          config: readLenientRecord(spec.config),
          intervalSeconds:
            readLenient({ schema: z.number(), value: spec.intervalSeconds }) ?? 60,
          collectors: readLenientArray(spec.collectors).map((value, index) => ({
            id: `collector-${index}`,
            ...readCollectorForValidation(value),
          })),
          existingConfigurationId: existingEntityId,
        },
        registry: deps.getHealthCheckRegistry(),
        collectorRegistry: deps.getCollectorRegistry(),
      });
      return issues.map((issue) => ({
        path: formatIssuePath({ path: issue.path }),
        message: issue.message,
      }));
    },

    reconcile: async ({
      entity,
      existingEntityId,
      context,
    }: {
      entity: {
        metadata: { name: string; title?: string; description?: string };
        spec: HealthcheckSpec;
      };
      existingEntityId?: string;
      context: ReconcileContext;
    }) => {
      const service = deps.createService();
      const spec = entity.spec;

      // Look up strategy using strictly the fully qualified ID
      const healthCheckRegistry = deps.getHealthCheckRegistry();
      const allStrategies = healthCheckRegistry.getStrategiesWithMeta();
      const matchStrategy = allStrategies.find((s) => s.qualifiedId === spec.strategy);

      if (!matchStrategy) {
        throw new Error(
          `Unknown health check strategy "${spec.strategy}". ` +
            `Available: ${allStrategies
              .map((s) => s.qualifiedId)
              .join(", ")}`,
        );
      }
      
      const strategy = matchStrategy.strategy;

      // Resolvability check ONLY: resolving `${{ secrets.* }}` references in
      // `x-secret` fields surfaces a missing/undeclared secret as a clear
      // apply-time error. The RESOLVED VALUES ARE DISCARDED - the ORIGINAL
      // spec (references intact) is what gets validated and persisted, so a
      // resolved secret never lands in the stored row. The executor resolves
      // references just-in-time at run.
      await context.resolveSecretsBySchema({
        value: spec.config,
        schema: strategy.config.schema,
      });

      // Migrate-then-validate-strict: authored gitops YAML may be in an OLD
      // config shape, so run the migration chain (assume-v1-on-read) before
      // strict validation. Old-shape YAML still applies; genuine typos
      // (unknown keys no migration accounts for) are still rejected. Shares the
      // exact strict-validate path the `validateConfiguration` RPC uses, so the
      // two agree on what counts as valid. A strategy config is always a plain
      // object validated by the strategy's own schema, so narrowing the
      // `unknown` result to the stored `Record` shape is safe. Secret fields
      // hold reference strings here, which validate as ordinary strings.
      const strategyResult = await validateVersionedConfigStrict({
        config: strategy.config,
        value: spec.config,
        basePath: ["config"],
      });
      if (!strategyResult.ok) {
        throw new Error(
          `Strategy "${spec.strategy}" config validation failed: ${formatIssues(strategyResult.issues)}`,
        );
      }
      const migratedConfig = strategyResult.value as Record<string, unknown>;

      // Resolve and validate collector configs using their registry schemas
      const validatedCollectors = spec.collectors
        ? await Promise.all(
            spec.collectors.map(async (c) => {
              // Look up collector using strictly the fully qualified ID
              const collectorReg = deps.getCollectorRegistry();
              const allCollectors = collectorReg.getCollectors();
              const matchCollector = allCollectors.find(
                (col) => col.qualifiedId === c.collectorId
              );

              if (!matchCollector) {
                throw new Error(
                  `Unknown collector "${c.collectorId}". ` +
                    `Available: ${allCollectors
                      .map((col) => col.qualifiedId)
                      .join(", ")}`,
                );
              }
              const registered = matchCollector;

              // Resolvability check ONLY (see the strategy-config note): the
              // resolved values are discarded and the ORIGINAL config (with
              // references intact) is validated and persisted.
              await context.resolveSecretsBySchema({
                value: c.config,
                schema: registered.collector.config.schema,
              });

              // Migrate-then-validate-strict: authored gitops YAML may use an
              // OLD collector config shape. Run the migration chain before
              // strict validation so old-shape YAML still applies while
              // genuine typos are still rejected. Shares the exact strict-
              // validate path the `validateConfiguration` RPC uses. A collector
              // config is always a plain object validated by the collector's
              // schema, so narrowing the `unknown` result to the stored
              // `Record` shape is safe.
              const collectorResult = await validateVersionedConfigStrict({
                config: registered.collector.config,
                value: c.config,
                basePath: ["config"],
              });
              if (!collectorResult.ok) {
                throw new Error(
                  `Collector "${c.collectorId}" config validation failed: ${formatIssues(collectorResult.issues)}`,
                );
              }
              const migratedCollectorConfig = collectorResult.value as Record<
                string,
                unknown
              >;

              return { ...c, config: migratedCollectorConfig };
            }),
          )
        : undefined;

      // Create or update configuration
      const displayName = entity.metadata.title ?? entity.metadata.name;

      if (existingEntityId && !existingEntityId.startsWith("pending-")) {
        const before = await service.getConfiguration(existingEntityId);
        const assignmentDefaults = AssignmentDefaultsSchema.parse(
          spec.assignmentDefaults ?? {},
        );
        // Same collector duplicate guard + advisory lock as the router, so a
        // GitOps apply cannot create the duplicate (e.g. a second alert for one
        // log pattern) the UI/API refuse.
        const result = await runWithDuplicateGuard({
          database: deps.getDb(),
          collectorRegistry: deps.getCollectorRegistry(),
          strategyConfig: migratedConfig,
          collectors: validatedCollectors,
          existingConfigurationId: existingEntityId,
          write: () =>
            service.updateConfigurationDetailed(
              existingEntityId,
              {
                name: displayName,
                strategyId: spec.strategy,
                config: migratedConfig,
                intervalSeconds: spec.intervalSeconds,
                collectors: validatedCollectors?.map((c) => ({
                  id: c.collectorId,
                  collectorId: c.collectorId,
                  config: c.config,
                  assertions: c.assertions,
                })),
                // Declarative: omitted defaults mean the platform defaults
                // (an empty object is stored as none).
                assignmentDefaults,
              },
              // GitOps is declarative: the authored YAML is the whole truth, so
              // an omitted secret field means "not set" and must be removed, not
              // silently restored from the stored row (keep-existing is UI-only).
              { mergeSecrets: false },
            ),
        });
        const updated = result?.configuration;
        // Inheriting assignments rewritten by a defaults change need the same
        // side effects as an assignment write.
        if (result) {
          await applyRewrittenAssignments({
            deps,
            configurationId: existingEntityId,
            rewrites: result.propagation.rewrites,
            logger: context.logger,
          });
        }
        // Every sync re-applies the YAML: log only a REAL change (diffed on the
        // redacted shapes, so no secret value enters the log).
        if (before && updated) {
          const changes = [
            ...buildConfigDiff({
              before: service.redactConfiguration(before),
              after: service.redactConfiguration(updated),
            }),
            // A change that only swaps a `${{ secrets.NAME }}` reference (names
            // only, never a value).
            ...(await buildSecretChanges({
              strategySchema: deps
                .getHealthCheckRegistry()
                .getStrategy(updated.strategyId)?.config.schema,
              getCollectorSchema: (collectorId) =>
                deps.getCollectorRegistry().getCollector(collectorId)?.collector
                  .config.schema,
              before,
              after: updated,
            })),
          ].slice(0, MAX_CHANGE_ENTRIES);
          if (changes.length > 0) {
            await logGitOpsChange({
              deps,
              logger: context.logger,
              record: {
                configurationId: existingEntityId,
                configurationName: updated.name,
                action: "updated",
                changes,
              },
            });
          }
        }
        // A config change (thresholds, assertions, interval) can move the
        // derived status of every system this check is assigned to. Match the
        // router's `updateConfiguration` handler: drop every system's cached
        // status (+ broadcast) so no pod serves stale health.
        await deps.getCache()?.invalidateAllSystems();
        context.logger.info(
          `GitOps: updated Healthcheck "${displayName}" (id: ${existingEntityId})`,
        );
        return { entityId: existingEntityId };
      }

      const config = await runWithDuplicateGuard({
        database: deps.getDb(),
        collectorRegistry: deps.getCollectorRegistry(),
        strategyConfig: migratedConfig,
        collectors: validatedCollectors,
        write: () =>
          service.createConfiguration({
            name: displayName,
            strategyId: spec.strategy,
            config: migratedConfig,
            intervalSeconds: spec.intervalSeconds,
            collectors: validatedCollectors?.map((c) => ({
              id: c.collectorId,
              collectorId: c.collectorId,
              config: c.config,
              assertions: c.assertions,
            })),
            assignmentDefaults: spec.assignmentDefaults
              ? AssignmentDefaultsSchema.parse(spec.assignmentDefaults)
              : undefined,
          }),
      });
      await logGitOpsChange({
        deps,
        logger: context.logger,
        record: {
          configurationId: config.id,
          configurationName: config.name,
          action: "created",
        },
      });
      // A new configuration could be associated with any system; match the
      // router's `createConfiguration` handler and drop every cached status.
      await deps.getCache()?.invalidateAllSystems();
      context.logger.info(
        `GitOps: created Healthcheck "${displayName}" (id: ${config.id})`,
      );
      return { entityId: config.id };
    },

    delete: async ({
      entityId,
      context,
    }: {
      entityName: string;
      entityId?: string;
      context: ReconcileContext;
    }) => {
      if (!entityId) return;
      const service = deps.createService();
      const existing = await service.getConfiguration(entityId);
      await service.deleteConfiguration(entityId);
      if (existing) {
        await logGitOpsChange({
          deps,
          logger: context.logger,
          record: {
            configurationId: entityId,
            configurationName: existing.name,
            action: "deleted",
          },
        });
      }
      // Match the router's `deleteConfiguration` handler: drop every cached
      // status since the removed check could have affected any system's rollup.
      await deps.getCache()?.invalidateAllSystems();
      context.logger.info(`GitOps: deleted Healthcheck (id: ${entityId})`);
    },
  };
}

/**
 * Build the System → healthchecks extension definition.
 *
 * Resolves health check entity references to configuration IDs via
 * `context.resolveEntityRef`, then manages system ↔ health check associations.
 */
export function buildSystemHealthcheckExtension(
  deps: HealthcheckGitOpsKindsDeps,
): EntityKindExtensionDefinition<SystemHealthcheckExtension> {
  return {
    apiVersion: CHECKSTACK_API_VERSION,
    kind: "System",
    namespace: "healthchecks",
    specSchema: systemHealthcheckExtensionSchema,
    docs: systemHealthchecksExtensionDocs,

    reconcile: async ({
      entity,
      extensionSpec,
      entityId,
      context,
    }: {
      entity: { metadata: { name: string } };
      extensionSpec: SystemHealthcheckExtension;
      entityId: string;
      context: ReconcileContext;
    }) => {
      if (!extensionSpec || extensionSpec.length === 0) return;

      const service = deps.createService();

      // entityId is injected directly from the base reconciler — no provenance lookup needed
      const systemEntityId = entityId;

      // Assignments before this sync, so the change log records only real
      // assign/unassign transitions (every sync re-applies the YAML).
      const previousAssociations =
        await service.getSystemConfigurations(systemEntityId);
      const previouslyAssigned = new Set(
        previousAssociations.map((association) => association.id),
      );

      // Resolve each healthcheck ref → configurationId
      const desiredConfigIds = new Set<string>();

      for (const entry of extensionSpec) {
        const configId = await context.resolveEntityRef({
          kind: entry.ref.kind,
          entityName: entry.ref.name,
        });

        if (!configId) {
          throw new Error(
            `Cannot resolve ${entry.ref.kind} ref "${entry.ref.name}" — ensure the entity exists`,
          );
        }

        desiredConfigIds.add(configId);

        // Build state thresholds from the shorthand
        const stateThresholds =
          entry.degradedThreshold || entry.unhealthyThreshold
            ? {
                mode: "consecutive" as const,
                degraded: {
                  minFailureCount: entry.degradedThreshold ?? 2,
                },
                unhealthy: {
                  minFailureCount: entry.unhealthyThreshold ?? 5,
                },
              }
            : undefined;

        // Materialise the (possibly partial) policy through the full
        // schema so DEFAULT_NOTIFICATION_POLICY fields fill in any
        // keys the operator omitted. Omitting `notificationPolicy`
        // entirely leaves the stored value as null (defaults applied
        // at read time).
        const notificationPolicy = entry.notificationPolicy
          ? NotificationPolicySchema.parse(entry.notificationPolicy)
          : undefined;

        // A setting the YAML omits follows the check's `assignmentDefaults`
        // (the platform default when the check sets none).
        const inherit = gitOpsInheritedFields({
          entry,
          previouslyInherited: await service.getInheritedFields({
            systemId: systemEntityId,
            configurationId: configId,
          }),
        });

        await service.associateSystem({
          systemId: systemEntityId,
          configurationId: configId,
          enabled: true,
          stateThresholds,
          satelliteIds: entry.satelliteIds,
          includeLocal: entry.includeLocal,
          notificationPolicy,
          // null = an explicit Automatic; omitted = the check's default.
          recoverySeconds: entry.recoverySeconds,
          inherit,
        });
        if (!previouslyAssigned.has(configId)) {
          await logGitOpsChange({
            deps,
            logger: context.logger,
            record: {
              configurationId: configId,
              configurationName: entry.ref.name,
              systemId: systemEntityId,
              action: "assigned",
            },
          });
        }

        // Reconcile this system's per-env recurring jobs so the new
        // association starts probing right away (system-scoped: add/update
        // only, orphan cleanup is owned by the periodic full reconcile).
        await reconcileHealthCheckJobs({
          db: deps.getDb(),
          queueManager: deps.getQueueManager(),
          catalogClient: deps.getCatalogClient(),
          logger: context.logger,
          systemId: systemEntityId,
        });

        context.logger.info(
          `GitOps: associated ${entry.ref.kind} "${entry.ref.name}" (${configId}) with System "${entity.metadata.name}" and scheduled execution`,
        );
      }

      // Remove stale associations not in the spec
      const currentAssociations =
        await service.getSystemConfigurations(systemEntityId);
      for (const existing of currentAssociations) {
        if (!desiredConfigIds.has(existing.id)) {
          await service.disassociateSystem(systemEntityId, existing.id);
          await logGitOpsChange({
            deps,
            logger: context.logger,
            record: {
              configurationId: existing.id,
              configurationName: existing.name,
              systemId: systemEntityId,
              action: "unassigned",
            },
          });
          context.logger.info(
            `GitOps: removed stale association ${existing.id} from System "${entity.metadata.name}"`,
          );
        }
      }

      // Every association add/remove above changes THIS system's derived
      // rollup (a check enters/leaves worst-wins), so drop its cached status
      // (rollup + all env keys) and broadcast — mirroring the router's
      // associate/disassociate handlers.
      await deps.getCache()?.invalidateSystem(systemEntityId);
    },
  };
}

// ─── Registration Entry Point ──────────────────────────────────────────────

/**
 * Register all healthcheck-related GitOps entity kinds and extensions.
 * Called from healthcheck-backend's `register()` phase.
 */
export function registerHealthcheckGitOpsKinds({
  kindRegistry,
  ...deps
}: HealthcheckGitOpsKindsDeps & {
  kindRegistry: EntityKindRegistry;
}): void {
  kindRegistry.register(buildHealthcheckKind(deps));
  kindRegistry.registerKindExtension(
    buildSystemHealthcheckExtension(deps),
  );
}

/**
 * Register spec schema documentation for the Healthcheck kind.
 * Called from healthcheck-backend's `afterPluginsReady` phase once registries are populated.
 */
export function registerHealthcheckGitOpsDocumentation({
  kindRegistry,
  healthCheckRegistry,
  collectorRegistry,
}: {
  kindRegistry: EntityKindRegistry;
  healthCheckRegistry: HealthCheckRegistry;
  collectorRegistry: CollectorRegistry;
}): void {
  // 1. Register documentation for strategy configs (fieldPath: "config")
  for (const registered of healthCheckRegistry.getStrategiesWithMeta()) {
    kindRegistry.registerSpecSchemaDocumentation({
      apiVersion: CHECKSTACK_API_VERSION,
      kind: "Healthcheck",
      fieldPath: "config",
      variantId: registered.qualifiedId,
      label: registered.strategy.label,
      description: `ID: ${registered.qualifiedId}\n\n${resolveOptionalText(registered.strategy.description) ?? ""}`,
      schema: registered.strategy.config.schema,
    });
  }

  // 2. Register documentation for collector configs (fieldPath: "collectors[].config")
  for (const registered of collectorRegistry.getCollectors()) {
    const supportedStrategyIds = healthCheckRegistry
      .getStrategiesWithMeta()
      .filter((s) =>
        registered.collector.supportedPlugins.some(
          (p) => p.pluginId === s.ownerPluginId,
        ),
      )
      .map((s) => s.qualifiedId);

    kindRegistry.registerSpecSchemaDocumentation({
      apiVersion: CHECKSTACK_API_VERSION,
      kind: "Healthcheck",
      fieldPath: "collectors[].config",
      variantId: registered.qualifiedId,
      label: registered.collector.label,
      description: `ID: ${registered.qualifiedId}\n\n${resolveOptionalText(registered.collector.description) ?? ""}`,
      schema: registered.collector.config.schema,
      conditions: [
        {
          fieldPath: "config",
          variantIds: supportedStrategyIds,
        },
      ],
    });

    // 3. Register documentation for collector rules (fieldPath:
    // "collectors[].assertions"), from the collector's result contract: the
    // assertable fields with label, kind, unit and valid operators.
    const contract = registered.collector.resultContract.toDto();
    const fieldLines = contract.assertable.map(
      (field) =>
        `- \`${field.field}\` (${field.label}, ${field.kind}${field.unit ? `, ${field.unit}` : ""}): ${operatorsForKind(field.kind).join(", ")}`,
    );
    kindRegistry.registerSpecSchemaDocumentation({
      apiVersion: CHECKSTACK_API_VERSION,
      kind: "Healthcheck",
      fieldPath: "collectors[].assertions",
      variantId: `${registered.qualifiedId}.rules`,
      label: `${resolveText(registered.collector.label)} rules`,
      description: [
        `Rules graded against the result of ${resolveText(registered.collector.label)}. Assertable fields and their operators:`,
        "",
        ...fieldLines,
      ].join("\n"),
      schema: AssertionSetInputSchema,
      conditions: [
        {
          fieldPath: "collectors[].config",
          variantIds: [registered.qualifiedId],
        },
      ],
    });
  }
}

/**
 * Spec-relative path of a configuration issue: the validator addresses the
 * strategy as `strategyId`, the manifest calls it `strategy`.
 */
function formatIssuePath({
  path,
}: {
  path: ReadonlyArray<string | number>;
}): string {
  const [first, ...rest] = path;
  const segments = first === "strategyId" ? ["strategy", ...rest] : path;
  let result = "";
  for (const segment of segments) {
    result +=
      typeof segment === "number"
        ? `[${segment}]`
        : result === ""
          ? segment
          : `.${segment}`;
  }
  return result;
}

/**
 * Render the structured issues from {@link validateVersionedConfigStrict} into
 * a single human-readable message for the thrown GitOps reconcile error,
 * preserving the per-field path (e.g. `config.url: Invalid url`).
 */
function formatIssues(
  issues: Array<{ path: Array<string | number>; message: string }>,
): string {
  return issues
    .map((issue) =>
      issue.path.length > 0
        ? `${issue.path.join(".")}: ${issue.message}`
        : issue.message,
    )
    .join("; ");
}



