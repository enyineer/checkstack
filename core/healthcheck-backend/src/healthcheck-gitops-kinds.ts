import { z } from "zod";
import { type EntityKindDefinition, type EntityKindExtensionDefinition, type GitOpsKindExtensionPoint, type ReconcileContext } from "@checkstack/gitops-backend-api";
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
} from "@checkstack/healthcheck-backend-api";
import {
  AssignmentDefaultsSchema,
  CollectorConfigEntrySchema,
  CreateHealthCheckConfigurationSchema,
  healthCheckAccess,
  healthCheckContract,
  NotificationPolicySchema,
  RecoverySecondsSchema,
  type InheritableAssignmentField,
} from "@checkstack/healthcheck-common";
import { HealthCheckService } from "./service";
import type { HealthCheckCache } from "./cache";
import { validateVersionedConfigStrict } from "./validate-configuration";
import { AssertionSetInputSchema, operatorsForKind, StoredAssertionSetSchema } from "@checkstack/common";
import type { CollectorConfigEntry } from "@checkstack/healthcheck-common";
import type { QueueManager } from "@checkstack/queue-api";
import type { EmitHookFn, SafeDatabase } from "@checkstack/backend-api";
import type { SignalService } from "@checkstack/signal-common";
import {
  resolveOptionalText,
  resolveText,
  type InferClient,
} from "@checkstack/common";
import type { CatalogApi } from "@checkstack/catalog-common";
import type * as schema from "./schema";
import {
  createHealthCheckMutations,
  type MutationActor,
} from "./config-mutations";
import type { SatelliteReadinessReader } from "./satellite-readiness-guard";
import {
  healthcheckKindDocs,
  systemHealthchecksExtensionDocs,
} from "./healthcheck-gitops-docs";
import {
  collectConfigurationIssues,
  storedCollectorConfig,
  type StoredConfigurationConfigs,
} from "./validate-configuration";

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
  /** Lazy accessor for the signal service (`healthcheck.config.changed`). */
  getSignalService?: () => SignalService | undefined;
  /** Recompute one system's rollup `health` entity (SLO downtimes). */
  recomputeSystemRollupHealth?: (systemId: string) => Promise<void>;
  /** What satellites report they can run; refuses an assignment they cannot run. */
  readSatellites?: SatelliteReadinessReader;
}

/**
 * What is stored for the check a manifest manages. Its values may stay above a
 * limit tightened since they were applied, so a manifest nobody touched keeps
 * syncing after an upgrade.
 */
async function storedConfigurationOf({
  deps,
  existingEntityId,
}: {
  deps: HealthcheckGitOpsKindsDeps;
  existingEntityId: string | undefined;
}): Promise<StoredConfigurationConfigs | undefined> {
  return existingEntityId === undefined || existingEntityId.startsWith("pending-")
    ? undefined
    : deps.createService().getConfiguration(existingEntityId);
}

/** The change-log actor of every GitOps write. */
const GITOPS_ACTOR: MutationActor = { source: "gitops", name: "GitOps" };

/**
 * The shared write path (config-mutations.ts) bound to the GitOps deps. Every
 * GitOps write goes through it - the same functions the RPC router calls - so
 * the two can never diverge in their side effects. The deps are lazy accessors
 * (populated in init, consumed during reconcile, which only runs after init).
 */
function gitOpsMutations({
  deps,
  logger,
}: {
  deps: HealthcheckGitOpsKindsDeps;
  logger: ReconcileContext["logger"];
}) {
  return createHealthCheckMutations({
    service: deps.createService(),
    database: deps.getDb(),
    registry: deps.getHealthCheckRegistry(),
    collectorRegistry: deps.getCollectorRegistry(),
    catalogClient: deps.getCatalogClient(),
    cache: deps.getCache(),
    getEmitHook: () => deps.getEmitHook?.(),
    signalService: deps.getSignalService?.(),
    recomputeSystemRollupHealth: deps.recomputeSystemRollupHealth,
    readSatellites: deps.readSatellites,
    logger,
  });
}

/**
 * Assign stable, UNIQUE entry ids to the collectors of a GitOps spec. Internal
 * secrets (and run results) are keyed by the entry id, so two collectors of
 * the same type must never share one, and an id must survive re-syncs:
 *
 * - The k-th collector of a type reuses the id of the k-th STORED entry of that
 *   type (keeps UI-created UUIDs and ids written by earlier syncs, including
 *   the legacy `id === collectorId` ones, so their secrets stay attached).
 * - Otherwise (a new entry, or a stored id already taken - the legacy collision
 *   where two entries of one type were both stored as `collectorId`) the id is
 *   derived: `collectorId` for the first of its type, `collectorId#<k+1>` for
 *   the rest, so a fresh apply yields the same ids every time.
 */
export function assignGitOpsCollectorEntryIds<
  T extends { collectorId: string },
>({
  collectors,
  stored,
}: {
  collectors: ReadonlyArray<T>;
  stored:
    | ReadonlyArray<Pick<CollectorConfigEntry, "id" | "collectorId">>
    | undefined;
}): Array<T & { id: string }> {
  const storedByType = new Map<string, string[]>();
  for (const entry of stored ?? []) {
    const ids = storedByType.get(entry.collectorId) ?? [];
    ids.push(entry.id);
    storedByType.set(entry.collectorId, ids);
  }
  const used = new Set<string>();
  const occurrences = new Map<string, number>();
  return collectors.map((collector) => {
    const occurrence = occurrences.get(collector.collectorId) ?? 0;
    occurrences.set(collector.collectorId, occurrence + 1);
    let id = storedByType.get(collector.collectorId)?.[occurrence];
    if (id === undefined || used.has(id)) {
      let n = occurrence;
      do {
        id = n === 0 ? collector.collectorId : `${collector.collectorId}#${n + 1}`;
        n += 1;
      } while (used.has(id));
    }
    used.add(id);
    return { ...collector, id };
  });
}

/** Collector entries of a spec, with GitOps entry ids, in the stored shape. */
function toCollectorEntries({
  collectors,
  stored,
}: {
  collectors:
    | ReadonlyArray<Omit<CollectorConfigEntry, "id">>
    | undefined;
  stored: CollectorConfigEntry[] | undefined;
}): CollectorConfigEntry[] | undefined {
  if (!collectors) return undefined;
  return assignGitOpsCollectorEntryIds({ collectors, stored }).map((entry) => ({
    id: entry.id,
    collectorId: entry.collectorId,
    config: entry.config,
    assertions: entry.assertions,
  }));
}

// ─── Healthcheck Spec Schema ───────────────────────────────────────────────

/**
 * GitOps spec for kind: Healthcheck, DERIVED from the create contract
 * (`CreateHealthCheckConfigurationSchema`, the shape the editor, the API and
 * the AI propose tool share) with `toGitOpsSpec`, so the three cannot drift:
 *
 * - `name` comes from the envelope (`metadata.title` / `metadata.name`),
 * - `strategyId` is authored as `strategy`,
 * - collector entries carry no `id` (the reconcile assigns stable, unique
 *   ids, see `assignGitOpsCollectorEntryIds`), everything else is the
 *   contract's collector entry.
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
      .array(
        CollectorConfigEntrySchema.omit({ id: true }).extend({
          // A manifest from 0.x may hold a rule beyond today's limits that the
          // check it manages already has. The shared validation refuses any other.
          assertions: StoredAssertionSetSchema.optional().describe(
            CollectorConfigEntrySchema.shape.assertions.description ?? "",
          ),
        }),
      )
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
      ref: entityRefTo({ kind: "Healthcheck" }).describe(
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
        .describe("Consecutive failures that take the system down (default 5 when only degradedThreshold is set). Omit both thresholds to follow the check's assignmentDefaults."),
      recoverySeconds: RecoverySecondsSchema.optional().describe(
        "How long the check must keep passing before its problem closes, in seconds (60 to 86400). null = Automatic (about two runs, between 2 and 30 minutes). Omit to follow the check's assignmentDefaults.",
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
        .describe("Notification behavior for this assignment only; omitted fields use the platform default. Omit the whole block to follow the check's assignmentDefaults."),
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
      schema: StoredAssertionSetSchema,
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
    label: "Health check",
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
        stored: await storedConfigurationOf({ deps, existingEntityId }),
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

      // A manifest written before a limit was tightened keeps applying: a value
      // that equals what is stored may stay above the new limit.
      const storedConfiguration = await storedConfigurationOf({ deps, existingEntityId });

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
        stored: storedConfiguration?.config,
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
                  `Unknown check item "${c.collectorId}". ` +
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
                stored: storedCollectorConfig({ stored: storedConfiguration, entry: c }),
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
      const mutations = gitOpsMutations({ deps, logger: context.logger });

      const stored =
        existingEntityId && !existingEntityId.startsWith("pending-")
          ? await mutations.service.getConfiguration(existingEntityId)
          : undefined;
      if (existingEntityId && stored) {
        const result = await mutations.updateConfiguration({
          id: existingEntityId,
          stored,
          body: {
            name: displayName,
            strategyId: spec.strategy,
            config: migratedConfig,
            intervalSeconds: spec.intervalSeconds,
            // Declarative: no collectors in the manifest means none, while an
            // omitted field would keep the stored ones.
            collectors:
              toCollectorEntries({
                collectors: validatedCollectors,
                stored: stored.collectors,
              }) ?? [],
            // Declarative: omitted defaults mean the platform defaults
            // (an empty object is stored as none).
            assignmentDefaults: AssignmentDefaultsSchema.parse(
              spec.assignmentDefaults ?? {},
            ),
          },
          actor: GITOPS_ACTOR,
          queueManager: deps.getQueueManager(),
          // GitOps is declarative: the authored YAML is the whole truth, so an
          // omitted secret field means "not set" and must be removed, not
          // silently restored from the stored row (keep-existing is UI-only).
          mergeSecrets: false,
          // Every sync re-applies the YAML: log only a REAL change.
          logUnchanged: false,
        });
        if (result) {
          context.logger.info(
            `GitOps: updated Healthcheck "${displayName}" (id: ${existingEntityId})`,
          );
          return { entityId: existingEntityId };
        }
      }
      if (existingEntityId) {
        // The tracked check is gone (deleted outside GitOps): the manifest is
        // the desired state, so create it again below.
        context.logger.warn(
          `GitOps: Healthcheck "${displayName}" (id: ${existingEntityId}) no longer exists; creating it again`,
        );
      }

      const config = await mutations.createConfiguration({
        input: {
          name: displayName,
          strategyId: spec.strategy,
          config: migratedConfig,
          intervalSeconds: spec.intervalSeconds,
          collectors: toCollectorEntries({
            collectors: validatedCollectors,
            stored: undefined,
          }),
          assignmentDefaults: spec.assignmentDefaults
            ? AssignmentDefaultsSchema.parse(spec.assignmentDefaults)
            : undefined,
        },
        actor: GITOPS_ACTOR,
      });
      context.logger.info(
        `GitOps: created Healthcheck "${displayName}" (id: ${config.id})`,
      );
      return { entityId: config.id };
    },

    // The API delete: its declared `deletes` releases the check's team grants.
    deleteProcedure: healthCheckContract.deleteConfiguration,
    delete: async ({
      entityId,
      context,
    }: {
      entityName: string;
      entityId?: string;
      context: ReconcileContext;
    }) => {
      if (!entityId) return;
      await gitOpsMutations({ deps, logger: context.logger }).deleteConfiguration({
        id: entityId,
        actor: GITOPS_ACTOR,
        queueManager: deps.getQueueManager(),
      });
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
      // Omitted: this manifest does not manage the assignments. An empty list
      // is a desired set like any other and unassigns every check.
      if (!extensionSpec) return;

      const mutations = gitOpsMutations({ deps, logger: context.logger });
      const service = mutations.service;
      const queueManager = deps.getQueueManager();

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
          apiVersion: entry.ref.apiVersion,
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

        // Materialize the (possibly partial) policy through the full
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

        // The router's write path. A re-applied, unchanged entry records
        // nothing and runs no side effects (every sync re-applies the YAML;
        // re-pushing every satellite each sync would be pure noise).
        await mutations.associateSystem({
          assignment: {
            systemId: systemEntityId,
            configurationId: configId,
            enabled: true,
            stateThresholds,
            satelliteIds: entry.satelliteIds,
            // The YAML is the whole assignment: an omitted flag means its
            // documented default, not "keep what is stored".
            includeLocal: entry.includeLocal ?? true,
            notificationPolicy,
            // null = an explicit Automatic; omitted = the check's default.
            recoverySeconds: entry.recoverySeconds,
            inherit,
          },
          actor: GITOPS_ACTOR,
          queueManager,
          alreadyAssociated: previouslyAssigned.has(configId),
          configurationName: entry.ref.name,
          onlyWhenChanged: true,
        });

        context.logger.info(
          `GitOps: associated ${entry.ref.kind} "${entry.ref.name}" (${configId}) with System "${entity.metadata.name}"`,
        );
      }

      // Remove stale associations not in the spec
      const currentAssociations =
        await service.getSystemConfigurations(systemEntityId);
      for (const existing of currentAssociations) {
        if (!desiredConfigIds.has(existing.id)) {
          await mutations.disassociateSystem({
            systemId: systemEntityId,
            configurationId: existing.id,
            configurationName: existing.name,
            actor: GITOPS_ACTOR,
            queueManager,
          });
          context.logger.info(
            `GitOps: removed stale association ${existing.id} from System "${entity.metadata.name}"`,
          );
        }
      }
    },
  };
}

// ─── Registration Entry Point ──────────────────────────────────────────────

/**
 * Register all healthcheck-related GitOps entity kinds and extensions.
 * Called from healthcheck-backend's `init`.
 */
export function registerHealthcheckGitOpsKinds({
  kindRegistry,
  ...deps
}: HealthcheckGitOpsKindsDeps & {
  kindRegistry: GitOpsKindExtensionPoint;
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
  kindRegistry: GitOpsKindExtensionPoint;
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



