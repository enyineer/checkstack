/**
 * Healthcheck triggers + actions registered with the Automation Platform.
 *
 * Triggers:
 *   - `healthcheck.system.degraded` — existing directional hook
 *   - `healthcheck.system.healthy` — existing directional hook
 *   - `healthcheck.system.health_changed` — new umbrella hook,
 *     fires on every aggregated-health transition. Carries both the
 *     previous and new statuses so subscribers don't have to listen
 *     to two hooks and coalesce themselves.
 *
 * Actions:
 *   - `healthcheck.run_now`: enqueue a one-off run of a specific
 *     `(systemId, configurationId)` assignment. The recurring
 *     schedule keeps ticking; this just nudges the queue.
 *   - `healthcheck.enable_assignment` /
 *     `healthcheck.disable_assignment`: flip the `enabled` flag on an
 *     existing assignment via `service.setAssignmentEnabled`. Emits
 *     the existing `assignmentChanged` hook so the satellite-config
 *     relay picks up the change.
 *
 * Mutation actions emit hooks themselves (via the `emitHook` factory
 * dep) so downstream automations + caches react the same way as
 * RPC-driven mutations.
 */
import { defineArtifactType } from "@checkstack/automation-backend-api";
import { entityRef } from "@checkstack/automation-common";
import { z } from "zod";
import {
  emitResourceLifecycle,
  type EmitHookFn,
} from "@checkstack/backend-api";
import {
  configString,
  Versioned,
  type PlainConfigMeta,
} from "@checkstack/common";
import type { QueueManager } from "@checkstack/queue-api";
import type { InferClient } from "@checkstack/common";
import {
  catalogAccess,
  catalogResourceTypes,
  type CatalogApi,
} from "@checkstack/catalog-common";
import type { DefinedAction, DefinedTrigger, EntityChangeOf, RunAsAccess, RunAsRequirement } from "@checkstack/automation-backend-api";
import {
  defineAction,
  defineTrigger,
  defineNumericStateTrigger,
  numericStatePayloadFields,
  dryRunPlan,
  dryRunProblems,
  refusedBy,
  runAsProblems,
  defineEntityTrigger,
  type AnyEntityTriggerSpec,
  type EntityChangePayloadMapper,
} from "@checkstack/automation-backend-api";
import { extractNumericField, numericFieldProblem } from "./numeric-field";
import {
  healthCheckAccess,
  healthCheckResourceTypes,
  HealthCheckStatusSchema,
  SystemHealthStatusSchema,
} from "@checkstack/healthcheck-common";

import { classifyHealthChange, healthCheckHooks, isDownHealthStatus } from "@checkstack/healthcheck-backend-api";
import {
  healthChangeToPayload,
  healthEntity,
  type HealthEntityState,
} from "./health-entity";
import {
  HEALTH_CHECK_QUEUE,
  type HealthCheckJobPayload,
} from "./queue-executor";
import type { HealthCheckService } from "./service";

// ─── Payload schemas — match the hook payloads exactly ─────────────────

// Phase 3b: the optional `environmentId` is present only for a PER-ENVIRONMENT
// health change (the env-qualified `health` entity id); it is ABSENT for the
// system-rollup change. Existing automations reading `systemId` are unaffected
// (the rollup carries the bare systemId); new automations can filter on
// `environmentId` to react to a specific environment's health.
const systemDegradedPayloadSchema = z.object({
  systemId: entityRef("catalog.system"),
  environmentId: entityRef("catalog.environment").optional(),
  systemName: z.string().optional(),
  previousStatus: SystemHealthStatusSchema,
  newStatus: SystemHealthStatusSchema,
  healthyChecks: z.number(),
  totalChecks: z.number(),
  timestamp: z.iso.datetime(),
});

const systemHealthyPayloadSchema = z.object({
  systemId: entityRef("catalog.system"),
  environmentId: entityRef("catalog.environment").optional(),
  systemName: z.string().optional(),
  previousStatus: SystemHealthStatusSchema,
  healthyChecks: z.number(),
  totalChecks: z.number(),
  timestamp: z.iso.datetime(),
});

const systemHealthChangedPayloadSchema = z.object({
  systemId: entityRef("catalog.system"),
  environmentId: entityRef("catalog.environment").optional(),
  systemName: z.string().optional(),
  previousStatus: SystemHealthStatusSchema,
  newStatus: SystemHealthStatusSchema,
  healthyChecks: z.number(),
  totalChecks: z.number(),
  timestamp: z.iso.datetime(),
});

const checkFailedPayloadSchema = z.object({
  systemId: entityRef("catalog.system"),
  systemName: z.string().optional().describe("Display name of the system."),
  environmentId: entityRef("catalog.environment")
    .nullable()
    .optional()
    .describe("Environment the run was for; null when the system has none."),
  configurationId: z.string(),
  configurationName: z
    .string()
    .optional()
    .describe("Display name of the health check."),
  status: HealthCheckStatusSchema,
  latencyMs: z.number().optional(),
  result: z
    .record(z.string(), z.unknown())
    .optional()
    .describe(
      "What the check collected. Only present when the service account may manage the health check.",
    ),
  timestamp: z.iso.datetime(),
});

// ─── Triggers ──────────────────────────────────────────────────────────

// Per-(system, environment) partition key for all entity-driven system-health
// triggers. Carrying `environmentId` here — NOT just on the payload — makes
// the automation engine's dwell / flapping / dedup windows partition per-env:
// one environment flapping doesn't get drowned out by the steady sibling,
// and N failing envs fire N distinct `system_health_changed` events with
// independent partitions (see the changeset "Make healthcheck triggers
// env-scoped"). `payload.systemId` stays the bare systemId, so existing
// recipes that read only `systemId` keep working. A bare rollup change
// (per `environmentId = null`) partitions on the bare systemId alone —
// the historical system-scoped window. The three trigger payloads all
// expose `{ systemId, environmentId? }`, so the partition function is shared
// via an inline closure that's structural-compatible with each.
function systemHealthPartitionKey<
  P extends { systemId: string; environmentId?: string },
>(p: P): string {
  return p.environmentId ? `${p.systemId}::${p.environmentId}` : p.systemId;
}

type HealthChange = EntityChangeOf<HealthEntityState>;

// The triggers share `classifyHealthChange` with the SLO and dependency
// consumers, so all of them agree on what an outage is. A create or a tombstone
// (one side missing) fires nothing: there is no transition to react to.

/**
 * Recovery: the system is measured healthy again. Losing its last measurement
 * (`unknown`) is no proof of that. Coming back from `unknown` does count: an
 * incident opened before the checks were paused is resolved by this trigger.
 */
function healthBecameHealthy(changed: HealthChange): boolean {
  const { recovered, newStatus } = classifyHealthChange(changed);
  return recovered && newStatus === "healthy";
}

/** Degradation: the system went down. A paused or removed check is no outage. */
function healthBecameDegraded(changed: HealthChange): boolean {
  return classifyHealthChange(changed).degraded;
}

/** Umbrella: any aggregate status transition. */
function healthStatusChanged(changed: HealthChange): boolean {
  const { previousStatus, newStatus } = classifyHealthChange(changed);
  return previousStatus !== null && newStatus !== null && previousStatus !== newStatus;
}

/**
 * The payload of a health TRANSITION trigger: the entity's domain payload with
 * both statuses present (the triggers only fire when both sides exist; a
 * missing side would be reported as `unknown`).
 */
export function healthTransitionPayload(changed: HealthChange) {
  return {
    ...healthChangeToPayload(changed),
    previousStatus: changed.prev?.status ?? "unknown",
    newStatus: changed.next?.status ?? "unknown",
  };
}

/** Looks up the display name of a system; `undefined` when it has none. */
export type ResolveSystemName = (args: {
  systemId: string;
}) => Promise<string | undefined>;

/**
 * `systemName` for a health payload. A health change carries ids only (the name
 * lives in the catalog), so it is looked up when the trigger fires. Best-effort:
 * an unreachable catalog leaves the optional field out, it never costs a run.
 */
async function withSystemName<T extends { systemId: string }>({
  payload,
  resolveSystemName,
}: {
  payload: T;
  resolveSystemName: ResolveSystemName;
}): Promise<T & { systemName?: string }> {
  try {
    const systemName = await resolveSystemName({ systemId: payload.systemId });
    return systemName === undefined ? payload : { ...payload, systemName };
  } catch {
    return payload;
  }
}

/** The health triggers and domain payload with `systemName` filled in. */
export function namedHealthPayloads({
  resolveSystemName,
}: {
  resolveSystemName: ResolveSystemName;
}): {
  triggers: AnyEntityTriggerSpec<HealthEntityState>[];
  toPayload: EntityChangePayloadMapper<HealthEntityState>;
} {
  const toPayload = (changed: HealthChange) =>
    withSystemName({
      payload: healthTransitionPayload(changed),
      resolveSystemName,
    });
  return {
    triggers: healthEntityTriggers.map((trigger) => ({ ...trigger, toPayload })),
    toPayload: (changed: HealthChange) =>
      withSystemName({
        payload: healthChangeToPayload(changed),
        resolveSystemName,
      }),
  };
}

export const systemDegradedTrigger = defineEntityTrigger({
  entity: healthEntity,
  id: "system_degraded",
  label: "System health degraded",
  description:
    "Fires when a system becomes degraded or goes down. Pausing or removing its checks does not count.",
  category: "Health",
  icon: "HeartPulse",
  payloadSchema: systemDegradedPayloadSchema,
  contextKey: ({ payload: p }) => systemHealthPartitionKey(p),
  contextKeyLabel: "system",
  toPayload: healthTransitionPayload,
  when: healthBecameDegraded,
  // Also once it got worse: a system that goes from degraded to down has not
  // recovered. Not when nothing measures it any more.
  stillHolds: ({ state }) => isDownHealthStatus(state.status),
});

export const systemHealthyTrigger = defineEntityTrigger({
  entity: healthEntity,
  id: "system_healthy",
  label: "System health restored",
  description: "Fires when a system is up again after it was degraded, down or not checked",
  category: "Health",
  icon: "HeartPulse",
  payloadSchema: systemHealthyPayloadSchema,
  contextKey: ({ payload: p }) => systemHealthPartitionKey(p),
  contextKeyLabel: "system",
  toPayload: healthTransitionPayload,
  when: healthBecameHealthy,
  stillHolds: ({ state }) => state.status === "healthy",
});

export const systemHealthChangedTrigger = defineEntityTrigger({
  entity: healthEntity,
  id: "system_health_changed",
  label: "System health changed",
  description:
    "Fires when the health of a system changes, with the old and the new status",
  category: "Health",
  icon: "HeartPulse",
  payloadSchema: systemHealthChangedPayloadSchema,
  contextKey: ({ payload: p }) => systemHealthPartitionKey(p),
  contextKeyLabel: "system",
  toPayload: healthTransitionPayload,
  when: healthStatusChanged,
  stillHolds: ({ state, payload }) => state.status === payload.newStatus,
});

/**
 * One run of one health check: the account needs the system AND the check, which
 * may be private to another team on a system everybody sees.
 */
const checkRunReads = ({
  payload,
}: {
  payload: { systemId: string; configurationId: string };
}): RunAsRequirement[] => [
  { rule: catalogAccess.system.read, ids: [payload.systemId] },
  { rule: healthCheckAccess.configuration.read, ids: [payload.configurationId] },
];

/**
 * The collected `result` can carry what the check read from its target, so, like
 * the detailed run history, it takes manage on the check.
 */
async function visibleCheckRun<
  T extends { configurationId: string; result?: unknown },
>({
  payload,
  runAsAccess,
}: {
  payload: T;
  runAsAccess: RunAsAccess;
}): Promise<T> {
  if (payload.result === undefined) return payload;
  const managed = await runAsAccess.accessibleIds({
    rule: healthCheckAccess.configuration.manage,
    ids: [payload.configurationId],
  });
  return managed.has(payload.configurationId)
    ? payload
    : { ...payload, result: undefined };
}

export const checkFailedTrigger = defineTrigger({
  id: "check_failed",
  label: "Health check failed",
  description:
    "Fires when one run of a health check does not pass",
  category: "Health",
  icon: "TriangleExclamationPoint",
  payloadSchema: checkFailedPayloadSchema,
  hook: healthCheckHooks.checkFailed,
  reads: ({ payload }) => checkRunReads({ payload }),
  visiblePayload: (args) => visibleCheckRun(args),
  contextKey: ({ payload: p }) => p.systemId,
  contextKeyLabel: "system",
});

const numericStatePayloadSchema = checkFailedPayloadSchema.extend(
  numericStatePayloadFields,
);

/**
 * `healthcheck.numeric_state`: fires off `healthcheck.check.completed` when a
 * numeric field of a check run (`latencyMs`, or a collector path such as
 * `collectors.http.responseTimeMs`) crosses an above/below threshold. The
 * platform ships no health-specific trigger; this one lives with the hook it
 * rides. Before 1.0 it was `automation.numeric_state` (stored automations are
 * rewritten by a data migration, and the former id stays an alias).
 */
export const numericStateTrigger = defineNumericStateTrigger({
  id: "numeric_state",
  label: "Numeric threshold",
  description:
    "Fires when a health-check numeric field (latency, a value of a check item) crosses an above/below threshold. Pair with `for:` for sustained thresholds.",
  category: "Health",
  icon: "Gauge",
  hook: healthCheckHooks.checkCompleted,
  payloadSchema: numericStatePayloadSchema,
  reads: ({ payload }) => checkRunReads({ payload }),
  visiblePayload: (args) => visibleCheckRun(args),
  readField: ({ payload, field }) => extractNumericField(payload, field),
  describeInvalidField: ({ field }) => numericFieldProblem({ field }),
  contextKey: ({ payload: p }) => p.systemId,
  contextKeyLabel: "system",
  aliases: ["automation.numeric_state"],
});

// The flapping trigger + its `flapping_detected` hook were removed. Flapping
// is now detected in the automation engine by a windowed-count gate on the
// `system_health_changed` trigger (raw change event + `filter` +
// `window: { count, minutes, refire: "once" }`) — no per-derived event.

/** The triggers the `health` entity fires, in declaration order. */
export const healthEntityTriggers = [
  systemDegradedTrigger,
  systemHealthyTrigger,
  systemHealthChangedTrigger,
];

// The hook-backed health trigger (a raw per-check sample is not an entity
// change).
export const healthCheckTriggers: DefinedTrigger[] = [
  checkFailedTrigger,
  numericStateTrigger,
];

// ─── Action configs ────────────────────────────────────────────────────

type FieldHelp = NonNullable<PlainConfigMeta["x-help"]>;

const systemField = ({
  description,
  help,
}: {
  description: string;
  help: FieldHelp;
}) =>
  configString({
    "x-resource": { type: catalogResourceTypes.system, action: "read" },
    "x-help": help,
  })
    .min(1)
    .max(200)
    .describe(description)
    .meta({ title: "System" });

const configurationField = ({
  description,
  help,
}: {
  description: string;
  help: FieldHelp;
}) =>
  configString({
    "x-resource": { type: healthCheckResourceTypes.configuration, action: "read" },
    "x-help": help,
  })
    .min(1)
    .max(200)
    .describe(description)
    .meta({ title: "Health check" });

const SYSTEM_HELP: FieldHelp = {
  summary: "The system the health check is assigned to.",
  details:
    "Pick a system, or use a template to act on the system from the event. Together with the health check it names one assignment.",
  example: "{{ trigger.payload.systemId }}",
};

const runNowConfigSchema = z.object({
  systemId: systemField({ description: "The system to check", help: SYSTEM_HELP }),
  configurationId: configurationField({
    description: "The health check to run now",
    help: {
      summary: "The health check to run once, right now.",
      details:
        "It must already be assigned to the system above; otherwise the step fails. The run is extra to the normal schedule and covers every environment of the assignment.",
    },
  }),
});

const assignmentToggleConfigSchema = z.object({
  systemId: systemField({
    description: "The system the health check is assigned to",
    help: SYSTEM_HELP,
  }),
  configurationId: configurationField({
    description: "The assigned health check to switch",
    help: {
      summary: "The assigned health check to pause or resume on this system.",
      details:
        "Only this system's assignment changes; the same check on other systems keeps running. It must already be assigned to the system above.",
    },
  }),
});

// ─── Artifact ──────────────────────────────────────────────────────────

const assignmentArtifactSchema = z.object({
  systemId: entityRef("catalog.system"),
  configurationId: entityRef("healthcheck.healthcheck").meta({ title: "Health check" }),
  enabled: z.boolean().optional().meta({ title: "Switched on" }),
  enqueued: z.boolean().optional().meta({ title: "Check started" }),
});

export type AssignmentArtifact = z.infer<typeof assignmentArtifactSchema>;

export const assignmentArtifactType = defineArtifactType({
  id: "assignment",
  label: "Health check of a system",
  description: "The health check, and the system it runs for, that a step started or switched",
  schema: assignmentArtifactSchema,
});

// ─── Action factory ────────────────────────────────────────────────────

export interface HealthCheckActionDeps {
  service: HealthCheckService;
  queueManager: QueueManager;
  catalogClient: InferClient<typeof CatalogApi>;
  emitHook: EmitHookFn;
  /**
   * The side effects of a toggled assignment besides the announcement: the
   * system's schedule, open problems, cached status and rollup.
   */
  afterAssignmentToggle: (args: { systemId: string }) => Promise<void>;
}

/** What the service account needs to run a system's checks now. */
const runNowRequires = (systemId: string): RunAsRequirement[] => [
  {
    rule: healthCheckAccess.configuration.operate,
    parentType: catalogResourceTypes.system,
    ids: [systemId],
  },
];

/**
 * What it needs to change a system's assignments: the gate of the RPC
 * `associateSystem`, which also asks for the system itself.
 */
const assignmentRequires = (systemId: string): RunAsRequirement[] => [
  {
    rule: healthCheckAccess.configuration.manage,
    parentType: catalogResourceTypes.system,
    ids: [systemId],
  },
  { rule: catalogAccess.system.manage, ids: [systemId] },
];

const NOTHING_TO_RUN =
  "The health check has nothing to run: the system is in none of the environments selected for it. Select other environments on the health check's assignment.";

/** The one-off jobs `run_now` enqueues, one per effective environment slice. */
export function planRunNowJobs({
  config,
  environmentIds,
}: {
  config: z.infer<typeof runNowConfigSchema>;
  environmentIds: (string | null)[];
}): HealthCheckJobPayload[] {
  return environmentIds.map((environmentId) => ({
    configId: config.configurationId,
    systemId: config.systemId,
    environmentId,
  }));
}

export function createHealthCheckActions(
  deps: HealthCheckActionDeps,
): DefinedAction[] {
  /** Read-only: the assignment's current state, or a problem text. */
  const lookupAssignment = async ({
    systemId,
    configurationId,
  }: {
    systemId: string;
    configurationId: string;
  }) => {
    const associations = await deps.service.getSystemAssociations(systemId);
    return associations.find((a) => a.configurationId === configurationId);
  };

  const dryRunToggle = async ({
    config,
    enabled,
    runAsAccess,
  }: {
    config: z.infer<typeof assignmentToggleConfigSchema>;
    enabled: boolean;
    runAsAccess: RunAsAccess | undefined;
  }) => {
    const denied = await runAsProblems({
      runAsAccess,
      requires: assignmentRequires(config.systemId),
    });
    if (denied.length > 0) return dryRunProblems<AssignmentArtifact>({ problems: denied });
    const assignment = await lookupAssignment(config);
    if (!assignment) {
      return dryRunProblems<AssignmentArtifact>({
        problems: [
          `Assignment not found: ${config.systemId} ↔ ${config.configurationId}`,
        ],
      });
    }
    return dryRunPlan<AssignmentArtifact>({
      summary: assignment.enabled === enabled
        ? `The assignment is already ${enabled ? "enabled" : "disabled"}; nothing would change.`
        : `Would ${enabled ? "enable" : "disable"} the health check "${assignment.configurationName}" on system ${config.systemId}.`,
      payload: {
        systemId: config.systemId,
        configurationId: config.configurationId,
        before: { enabled: assignment.enabled },
        after: { enabled },
      },
    });
  };

  const runNow = defineAction({
    id: "run_now",
    label: "Run health check now",
    description:
      "Enqueue a one-off run of the given assignment. Doesn't disturb the recurring schedule.",
    category: "Health",
    icon: "Play",
    config: new Versioned({ version: 1, schema: runNowConfigSchema }),
    produces: assignmentArtifactType,
    // Resolves the environment slices (read-only) and reports the jobs that
    // would be enqueued. Enqueues nothing.
    dryRun: async ({ config, runAsAccess }) => {
      const denied = await runAsProblems({
        runAsAccess,
        requires: runNowRequires(config.systemId),
      });
      if (denied.length > 0) return dryRunProblems({ problems: denied });
      const assignment = await lookupAssignment(config);
      if (!assignment) {
        return dryRunProblems({
          problems: [
            `Assignment not found: ${config.systemId} ↔ ${config.configurationId}`,
          ],
        });
      }
      const environmentIds = await deps.service.resolveEnqueueEnvironmentIds({
        systemId: config.systemId,
        configurationId: config.configurationId,
        catalogClient: deps.catalogClient,
      });
      if (environmentIds.length === 0) return dryRunProblems({ problems: [NOTHING_TO_RUN] });
      const jobs = planRunNowJobs({ config, environmentIds });
      return dryRunPlan({
        summary: `Would enqueue ${jobs.length} one-off run(s) of "${assignment.configurationName}" on system ${config.systemId}.`,
        payload: { queue: HEALTH_CHECK_QUEUE, jobs },
      });
    },
    execute: async ({ config, logger, runAsAccess }) => {
      const refused = refusedBy({
        problems: await runAsProblems({
          runAsAccess,
          requires: runNowRequires(config.systemId),
        }),
      });
      if (refused) return refused;
      const queue = deps.queueManager.getQueue<HealthCheckJobPayload>(
        HEALTH_CHECK_QUEUE,
      );
      // Enqueue one one-off job per effective environment slice so a manual
      // run covers exactly the same slices the recurring schedule does. An
      // assignment without environments enqueues a single env-less run
      // (`environmentId: null`).
      const environmentIds = await deps.service.resolveEnqueueEnvironmentIds({
        systemId: config.systemId,
        configurationId: config.configurationId,
        catalogClient: deps.catalogClient,
      });
      if (environmentIds.length === 0) return { ok: false, error: NOTHING_TO_RUN };
      for (const job of planRunNowJobs({ config, environmentIds })) {
        await queue.enqueue({ data: job });
      }
      logger.info(
        `Automation enqueued ${environmentIds.length} run(s) for ${config.systemId}:${config.configurationId}`,
      );
      return {
        ok: true,
        externalId: `${config.systemId}:${config.configurationId}`,
        artifact: {
          systemId: config.systemId,
          configurationId: config.configurationId,
          enqueued: true,
        },
      };
    },
  });

  const enableAssignment = defineAction({
    id: "enable_assignment",
    label: "Enable health check assignment",
    description:
      "Flip the `enabled` flag on an existing system↔configuration assignment to true.",
    category: "Health",
    icon: "Power",
    config: new Versioned({ version: 1, schema: assignmentToggleConfigSchema }),
    produces: assignmentArtifactType,
    // Reads the assignment and reports the before -> after; changes nothing.
    dryRun: async ({ config, runAsAccess }) =>
      dryRunToggle({ config, enabled: true, runAsAccess }),
    execute: async ({ config, logger, runAsAccess }) => {
      const refused = refusedBy({
        problems: await runAsProblems({
          runAsAccess,
          requires: assignmentRequires(config.systemId),
        }),
      });
      if (refused) return refused;
      const updated = await deps.service.setAssignmentEnabled(
        config.systemId,
        config.configurationId,
        true,
        {
          // An assignment is part of the configuration it belongs to: announce
          // the configuration as updated inside the write's own transaction.
          inTransaction: ({ tx }) =>
            emitResourceLifecycle({
              emitHook: deps.emitHook,
              event: "updated",
              resourceType: healthCheckResourceTypes.configuration,
              ids: [config.configurationId],
              changedFields: ["assignments"],
              tx,
            }),
        },
      );
      if (!updated) {
        return {
          ok: false,
          error: `Assignment not found: ${config.systemId} ↔ ${config.configurationId}`,
        };
      }
      await deps.afterAssignmentToggle({ systemId: config.systemId });
      await deps.emitHook({
        hook: healthCheckHooks.assignmentChanged,
        payload: {
          systemId: config.systemId,
          configurationId: config.configurationId,
        },
      });
      logger.info(
        `Automation enabled assignment ${config.systemId}:${config.configurationId}`,
      );
      return {
        ok: true,
        externalId: `${config.systemId}:${config.configurationId}`,
        artifact: {
          systemId: config.systemId,
          configurationId: config.configurationId,
          enabled: true,
        },
      };
    },
  });

  const disableAssignment = defineAction({
    id: "disable_assignment",
    label: "Disable health check assignment",
    description:
      "Flip the `enabled` flag on an existing system↔configuration assignment to false.",
    category: "Health",
    icon: "PowerOff",
    config: new Versioned({ version: 1, schema: assignmentToggleConfigSchema }),
    produces: assignmentArtifactType,
    // Reads the assignment and reports the before -> after; changes nothing.
    dryRun: async ({ config, runAsAccess }) =>
      dryRunToggle({ config, enabled: false, runAsAccess }),
    execute: async ({ config, logger, runAsAccess }) => {
      const refused = refusedBy({
        problems: await runAsProblems({
          runAsAccess,
          requires: assignmentRequires(config.systemId),
        }),
      });
      if (refused) return refused;
      const updated = await deps.service.setAssignmentEnabled(
        config.systemId,
        config.configurationId,
        false,
        {
          // An assignment is part of the configuration it belongs to: announce
          // the configuration as updated inside the write's own transaction.
          inTransaction: ({ tx }) =>
            emitResourceLifecycle({
              emitHook: deps.emitHook,
              event: "updated",
              resourceType: healthCheckResourceTypes.configuration,
              ids: [config.configurationId],
              changedFields: ["assignments"],
              tx,
            }),
        },
      );
      if (!updated) {
        return {
          ok: false,
          error: `Assignment not found: ${config.systemId} ↔ ${config.configurationId}`,
        };
      }
      await deps.afterAssignmentToggle({ systemId: config.systemId });
      await deps.emitHook({
        hook: healthCheckHooks.assignmentChanged,
        payload: {
          systemId: config.systemId,
          configurationId: config.configurationId,
        },
      });
      logger.info(
        `Automation disabled assignment ${config.systemId}:${config.configurationId}`,
      );
      return {
        ok: true,
        externalId: `${config.systemId}:${config.configurationId}`,
        artifact: {
          systemId: config.systemId,
          configurationId: config.configurationId,
          enabled: false,
        },
      };
    },
  });

  return [
    runNow,
    enableAssignment,
    disableAssignment,
  ];
}
