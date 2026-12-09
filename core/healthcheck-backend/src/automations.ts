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
import { z } from "zod";
import { configString, Versioned, type Hook } from "@checkstack/backend-api";
import type { QueueManager } from "@checkstack/queue-api";
import type { InferClient } from "@checkstack/common";
import {
  CATALOG_SYSTEM_OPTIONS_RESOLVER,
  type CatalogApi,
} from "@checkstack/catalog-common";
import type {
  ActionDefinition,
  TriggerDefinition,
} from "@checkstack/automation-backend";
import {
  dryRunPlan,
  dryRunProblems,
  makeEntityDrivenTriggerSetup,
} from "@checkstack/automation-backend";
import {
  HEALTHCHECK_CONFIGURATION_OPTIONS_RESOLVER,
  HealthCheckStatusSchema,
} from "@checkstack/healthcheck-common";

import { healthCheckHooks } from "./hooks";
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
  systemId: z.string(),
  environmentId: z.string().optional(),
  systemName: z.string().optional(),
  previousStatus: HealthCheckStatusSchema,
  newStatus: HealthCheckStatusSchema,
  healthyChecks: z.number(),
  totalChecks: z.number(),
  timestamp: z.string(),
});

const systemHealthyPayloadSchema = z.object({
  systemId: z.string(),
  environmentId: z.string().optional(),
  systemName: z.string().optional(),
  previousStatus: HealthCheckStatusSchema,
  healthyChecks: z.number(),
  totalChecks: z.number(),
  timestamp: z.string(),
});

const systemHealthChangedPayloadSchema = z.object({
  systemId: z.string(),
  environmentId: z.string().optional(),
  systemName: z.string().optional(),
  previousStatus: HealthCheckStatusSchema,
  newStatus: HealthCheckStatusSchema,
  healthyChecks: z.number(),
  totalChecks: z.number(),
  timestamp: z.string(),
});

const checkFailedPayloadSchema = z.object({
  systemId: z.string(),
  configurationId: z.string(),
  status: HealthCheckStatusSchema,
  latencyMs: z.number().optional(),
  result: z.record(z.string(), z.unknown()).optional(),
  timestamp: z.string(),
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

export const systemDegradedTrigger: TriggerDefinition<
  z.infer<typeof systemDegradedPayloadSchema>
> = {
  id: "system_degraded",
  displayName: "System health degraded",
  description:
    "Fires when a system's health transitions from healthy to degraded/unhealthy",
  category: "Health",
  icon: "HeartPulse",
  payloadSchema: systemDegradedPayloadSchema,
  // Entity-driven (§10.3): fired by the `health` entity change deriver via
  // Stage-1 routing, not a hook. No-op setup keeps it in the editor catalog.
  setup: makeEntityDrivenTriggerSetup<
    z.infer<typeof systemDegradedPayloadSchema>
  >(),
  // Per-(system, env); bare systemId for the rollup change (env-less).
  contextKey: (p) => systemHealthPartitionKey(p),
  contextKeyLabel: "system",
};

export const systemHealthyTrigger: TriggerDefinition<
  z.infer<typeof systemHealthyPayloadSchema>
> = {
  id: "system_healthy",
  displayName: "System health restored",
  description: "Fires when a system's health recovers to healthy",
  category: "Health",
  icon: "HeartPulse",
  payloadSchema: systemHealthyPayloadSchema,
  // Entity-driven (§10.3): fired by the `health` entity change deriver.
  setup: makeEntityDrivenTriggerSetup<
    z.infer<typeof systemHealthyPayloadSchema>
  >(),
  contextKey: (p) => systemHealthPartitionKey(p),
  contextKeyLabel: "system",
};

export const systemHealthChangedTrigger: TriggerDefinition<
  z.infer<typeof systemHealthChangedPayloadSchema>
> = {
  id: "system_health_changed",
  displayName: "System health changed",
  description:
    "Fires on every aggregated-health transition — carries previous + new status",
  category: "Health",
  icon: "HeartPulse",
  payloadSchema: systemHealthChangedPayloadSchema,
  // Entity-driven (§10.3): fired by the `health` entity change deriver.
  setup: makeEntityDrivenTriggerSetup<
    z.infer<typeof systemHealthChangedPayloadSchema>
  >(),
  contextKey: (p) => systemHealthPartitionKey(p),
  contextKeyLabel: "system",
};

export const checkFailedTrigger: TriggerDefinition<
  z.infer<typeof checkFailedPayloadSchema>
> = {
  id: "check_failed",
  displayName: "Health check failed",
  description:
    "Fires when an individual check run completes with a non-`healthy` status",
  category: "Health",
  icon: "TriangleAlert",
  payloadSchema: checkFailedPayloadSchema,
  hook: healthCheckHooks.checkFailed,
  contextKey: (p) => p.systemId,
  contextKeyLabel: "system",
};

// The flapping trigger + its `flapping_detected` hook were removed. Flapping
// is now detected in the automation engine by a windowed-count gate on the
// `system_health_changed` trigger (raw change event + `filter` +
// `window: { count, minutes, refire: "once" }`) — no per-derived event.

// Triggers carry heterogeneous config types (all healthcheck triggers are
// currently config-less). The registry accepts the `<unknown, unknown>` shape
// and re-validates config against each trigger's own versioned `config` at load,
// so the registration array is widened here — mirroring
// `registerBuiltinTriggers` in automation-backend.
export const healthCheckTriggers: TriggerDefinition<unknown, unknown>[] = [
  systemDegradedTrigger as unknown as TriggerDefinition<unknown, unknown>,
  systemHealthyTrigger as unknown as TriggerDefinition<unknown, unknown>,
  systemHealthChangedTrigger as unknown as TriggerDefinition<unknown, unknown>,
  checkFailedTrigger as unknown as TriggerDefinition<unknown, unknown>,
];

// ─── Action configs ────────────────────────────────────────────────────

const systemField = (description: string) =>
  configString({
    "x-options-resolver": CATALOG_SYSTEM_OPTIONS_RESOLVER,
    "x-searchable": true,
  })
    .min(1)
    .describe(description)
    .meta({ title: "System" });

const configurationField = (description: string) =>
  configString({
    "x-options-resolver": HEALTHCHECK_CONFIGURATION_OPTIONS_RESOLVER,
    "x-searchable": true,
  })
    .min(1)
    .describe(description)
    .meta({ title: "Health check" });

const runNowConfigSchema = z.object({
  systemId: systemField("The system to check"),
  configurationId: configurationField("The health check to run now"),
});

const assignmentToggleConfigSchema = z.object({
  systemId: systemField("The system the health check is assigned to"),
  configurationId: configurationField("The assigned health check to switch"),
});

// ─── Artifact ──────────────────────────────────────────────────────────

const assignmentArtifactSchema = z.object({
  systemId: z.string(),
  configurationId: z.string(),
  enabled: z.boolean().optional(),
  enqueued: z.boolean().optional(),
});

export type AssignmentArtifact = z.infer<typeof assignmentArtifactSchema>;

export const assignmentArtifactType = {
  id: "assignment",
  displayName: "Healthcheck assignment",
  description:
    "Identifies the system↔configuration assignment touched by an automation action",
  schema: assignmentArtifactSchema,
} as const;

// ─── Action factory ────────────────────────────────────────────────────

export interface HealthCheckActionDeps {
  service: HealthCheckService;
  queueManager: QueueManager;
  catalogClient: InferClient<typeof CatalogApi>;
  emitHook: <T>(hook: Hook<T>, payload: T) => Promise<void>;
}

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
): ActionDefinition<unknown, unknown>[] {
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
  }: {
    config: z.infer<typeof assignmentToggleConfigSchema>;
    enabled: boolean;
  }) => {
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

  const runNow: ActionDefinition<
    z.infer<typeof runNowConfigSchema>,
    AssignmentArtifact
  > = {
    id: "run_now",
    displayName: "Run health check now",
    description:
      "Enqueue a one-off run of the given assignment. Doesn't disturb the recurring schedule.",
    category: "Health",
    icon: "Play",
    config: new Versioned({ version: 1, schema: runNowConfigSchema }),
    produces: "assignment",
    // Resolves the environment slices (read-only) and reports the jobs that
    // would be enqueued. Enqueues nothing.
    dryRun: async ({ config, logger }) => {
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
        logger,
      });
      const jobs = planRunNowJobs({ config, environmentIds });
      return dryRunPlan({
        summary: `Would enqueue ${jobs.length} one-off run(s) of "${assignment.configurationName}" on system ${config.systemId}.`,
        payload: { queue: HEALTH_CHECK_QUEUE, jobs },
      });
    },
    execute: async ({ config, logger }) => {
      const queue = deps.queueManager.getQueue<HealthCheckJobPayload>(
        HEALTH_CHECK_QUEUE,
      );
      // Enqueue one one-off job per effective environment slice so a manual
      // run covers exactly the same slices the recurring schedule does. An
      // assignment with no effective environments enqueues a single env-less
      // run (`environmentId: null`).
      const environmentIds = await deps.service.resolveEnqueueEnvironmentIds({
        systemId: config.systemId,
        configurationId: config.configurationId,
        catalogClient: deps.catalogClient,
        logger,
      });
      for (const job of planRunNowJobs({ config, environmentIds })) {
        await queue.enqueue(job);
      }
      logger.info(
        `Automation enqueued ${environmentIds.length} run(s) for ${config.systemId}:${config.configurationId}`,
      );
      return {
        success: true,
        externalId: `${config.systemId}:${config.configurationId}`,
        artifact: {
          systemId: config.systemId,
          configurationId: config.configurationId,
          enqueued: true,
        },
      };
    },
  };

  const enableAssignment: ActionDefinition<
    z.infer<typeof assignmentToggleConfigSchema>,
    AssignmentArtifact
  > = {
    id: "enable_assignment",
    displayName: "Enable health check assignment",
    description:
      "Flip the `enabled` flag on an existing system↔configuration assignment to true.",
    category: "Health",
    icon: "Power",
    config: new Versioned({ version: 1, schema: assignmentToggleConfigSchema }),
    produces: "assignment",
    // Reads the assignment and reports the before -> after; changes nothing.
    dryRun: async ({ config }) => dryRunToggle({ config, enabled: true }),
    execute: async ({ config, logger }) => {
      const updated = await deps.service.setAssignmentEnabled(
        config.systemId,
        config.configurationId,
        true,
      );
      if (!updated) {
        return {
          success: false,
          error: `Assignment not found: ${config.systemId} ↔ ${config.configurationId}`,
        };
      }
      await deps.emitHook(healthCheckHooks.assignmentChanged, {
        systemId: config.systemId,
        configurationId: config.configurationId,
      });
      logger.info(
        `Automation enabled assignment ${config.systemId}:${config.configurationId}`,
      );
      return {
        success: true,
        externalId: `${config.systemId}:${config.configurationId}`,
        artifact: {
          systemId: config.systemId,
          configurationId: config.configurationId,
          enabled: true,
        },
      };
    },
  };

  const disableAssignment: ActionDefinition<
    z.infer<typeof assignmentToggleConfigSchema>,
    AssignmentArtifact
  > = {
    id: "disable_assignment",
    displayName: "Disable health check assignment",
    description:
      "Flip the `enabled` flag on an existing system↔configuration assignment to false.",
    category: "Health",
    icon: "PowerOff",
    config: new Versioned({ version: 1, schema: assignmentToggleConfigSchema }),
    produces: "assignment",
    // Reads the assignment and reports the before -> after; changes nothing.
    dryRun: async ({ config }) => dryRunToggle({ config, enabled: false }),
    execute: async ({ config, logger }) => {
      const updated = await deps.service.setAssignmentEnabled(
        config.systemId,
        config.configurationId,
        false,
      );
      if (!updated) {
        return {
          success: false,
          error: `Assignment not found: ${config.systemId} ↔ ${config.configurationId}`,
        };
      }
      await deps.emitHook(healthCheckHooks.assignmentChanged, {
        systemId: config.systemId,
        configurationId: config.configurationId,
      });
      logger.info(
        `Automation disabled assignment ${config.systemId}:${config.configurationId}`,
      );
      return {
        success: true,
        externalId: `${config.systemId}:${config.configurationId}`,
        artifact: {
          systemId: config.systemId,
          configurationId: config.configurationId,
          enabled: false,
        },
      };
    },
  };

  return [
    runNow as ActionDefinition<unknown, unknown>,
    enableAssignment as ActionDefinition<unknown, unknown>,
    disableAssignment as ActionDefinition<unknown, unknown>,
  ];
}
