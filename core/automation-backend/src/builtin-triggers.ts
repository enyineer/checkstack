/**
 * Built-in triggers shipped by automation-backend itself.
 *
 * Two setup-backed triggers (no plugin hook to subscribe to):
 *
 *   - `time.cron` — recurring queue job on a cron pattern.
 *   - `time.interval` — recurring queue job on a fixed interval.
 *
 * (The polling `template` trigger was removed in the reactive engine —
 * §7. Its real cases are covered reactively by the `numeric_state` /
 * `state` triggers + conditions, which wake on `ENTITY_CHANGED` instead of
 * re-evaluating on a timer.)
 *
 * Both share the same two-stage runtime structure:
 *
 *   1. A single shared queue (`automation-builtin-triggers`) accepts
 *      every recurring tick. A consumer registered at plugin init reads
 *      the payload's `jobId` and dispatches to whichever fire-callback
 *      was registered for that jobId.
 *   2. `setup()` is invoked once per (automation, trigger-config) pair
 *      by the standard trigger-subscriber machinery. It registers a
 *      fire-callback in a module-scoped map and calls
 *      `queue.scheduleRecurring(...)`; the matching teardown cancels
 *      the recurring job and drops the map entry.
 *
 * Restart semantics work the same way regardless of the queue
 * backend: `setupTriggerSubscriptions` re-runs every enabled
 * automation's `setup()` during `afterPluginsReady` on every boot,
 * and `setup()` calls `scheduleRecurring(...)` with a deterministic
 * jobId. On a persistent queue (BullMQ/Redis), the second call is an
 * in-place update of the surviving recurring job. On the in-memory
 * queue — whose recurring-schedule map gets wiped at shutdown — it
 * re-creates the schedule from scratch. Either way the schedule is
 * back in place by the time the consumer would dispatch.
 */
import { z } from "zod";
import { Versioned, type Logger } from "@checkstack/backend-api";
import type { QueueManager } from "@checkstack/queue-api";
import type { PluginMetadata } from "@checkstack/common";
import { createProblemTriggers } from "./problem-triggers";

import {
  defineTrigger,
  type DefinedTrigger,
  type DefinedTriggerOf,
} from "@checkstack/automation-backend-api";

// ─── Shared queue plumbing ─────────────────────────────────────────────

export const BUILTIN_TRIGGER_QUEUE = "automation-builtin-triggers";

export const BuiltinTriggerTickPayloadSchema = z.object({
  /**
   * Stable identifier matching the recurring `jobId` so the consumer
   * can route the tick to the right fire-callback.
   */
  jobId: z.string(),
});
export type BuiltinTriggerTickPayload = z.infer<
  typeof BuiltinTriggerTickPayloadSchema
>;

/**
 * Module-scoped registry of `jobId` → tick handler. Populated by
 * `setup()` on automation start, drained by the teardown returned
 * from `setup()` on disable/delete.
 *
 * Scoped here (not under a `Map` in init's closure) so the queue
 * consumer registered in init can look up the live entries.
 */
const tickHandlers = new Map<string, (logger: Logger) => Promise<void>>();

/**
 * Handle one tick of a built-in trigger schedule. Registered as the
 * `builtinTriggerWorker` (see `jobs.ts`); the per-automation schedules are
 * created by each trigger's `setup()` on the same queue.
 *
 * Time / template ticks are idempotent in spirit but a missed fire is
 * preferable to a duplicate fire (operators wire mutation actions on these),
 * so the worker declares `retries: 0`.
 */
export async function runBuiltinTriggerTick(args: {
  data: BuiltinTriggerTickPayload;
  logger: Logger;
}): Promise<void> {
  const { data, logger } = args;
  const handler = tickHandlers.get(data.jobId);
  if (!handler) {
    // Schedule may have outlived the trigger's setup - could happen across a
    // restart while jobs flush. Logging is enough; the consumer keeps going.
    logger.debug(
      `Built-in trigger tick for ${data.jobId} has no registered handler - skipping`,
    );
    return;
  }
  await handler(logger);
}

function buildJobId(args: {
  kind: "cron" | "interval";
  automationId: string;
  triggerId: string;
}): string {
  return `builtin:${args.kind}:${args.automationId}:${args.triggerId}`;
}

// ─── time.cron ─────────────────────────────────────────────────────────

/** Local id of the cron trigger (`automation.cron`). */
export const TIME_CRON_TRIGGER_ID = "cron";
/** Local id of the interval trigger (`automation.interval`). */
export const TIME_INTERVAL_TRIGGER_ID = "interval";

const cronConfigSchema = z.object({
  cronPattern: z
    .string()
    .min(1)
    .max(200)
    .describe("Cron expression — fires on each match (e.g. `*/5 * * * *`)"),
});

const timeTickPayloadSchema = z.object({
  firedAt: z.string().describe("ISO timestamp of when the tick fired"),
});

export type TimeCronConfig = z.infer<typeof cronConfigSchema>;
export type TimeTickPayload = z.infer<typeof timeTickPayloadSchema>;

export interface BuiltinTriggerDeps {
  queueManager: QueueManager;
}

export function createTimeCronTrigger(
  deps: BuiltinTriggerDeps,
): DefinedTriggerOf<TimeTickPayload, TimeCronConfig> {
  return defineTrigger({
    id: TIME_CRON_TRIGGER_ID,
    label: "Cron schedule",
    description:
      "Fires on a recurring cron pattern. Use for daily reports, periodic reconciliation, etc.",
    category: "Time",
    icon: "Clock",
    payloadSchema: timeTickPayloadSchema,
    config: new Versioned({ version: 1, schema: cronConfigSchema }),
    setup: async ({ config, identity, fire, logger }) => {
      const jobId = buildJobId({
        kind: "cron",
        automationId: identity.automationId,
        triggerId: identity.triggerId,
      });
      tickHandlers.set(jobId, async () => {
        await fire({ firedAt: new Date().toISOString() });
      });
      const queue = deps.queueManager.getQueue<BuiltinTriggerTickPayload>(
        BUILTIN_TRIGGER_QUEUE,
      );
      await queue.scheduleRecurring({
        data: { jobId },
        options: { jobId, cronPattern: config.cronPattern },
      });
      logger.debug(
        `Scheduled time.cron trigger for automation ${identity.automationId}: ${config.cronPattern}`,
      );
      return async () => {
        tickHandlers.delete(jobId);
        await queue.cancelRecurring({ jobId });
      };
    },
  });
}

// ─── time.interval ─────────────────────────────────────────────────────

const intervalConfigSchema = z.object({
  intervalSeconds: z
    .number()
    .int()
    .min(1)
    .max(31_536_000)
    .describe("Interval between fires, in seconds (1s – 1y)"),
});

export type TimeIntervalConfig = z.infer<typeof intervalConfigSchema>;

export function createTimeIntervalTrigger(
  deps: BuiltinTriggerDeps,
): DefinedTriggerOf<TimeTickPayload, TimeIntervalConfig> {
  return defineTrigger({
    id: TIME_INTERVAL_TRIGGER_ID,
    label: "Interval",
    description: "Fires on a fixed time interval (seconds).",
    category: "Time",
    icon: "Timer",
    payloadSchema: timeTickPayloadSchema,
    config: new Versioned({ version: 1, schema: intervalConfigSchema }),
    setup: async ({ config, identity, fire, logger }) => {
      const jobId = buildJobId({
        kind: "interval",
        automationId: identity.automationId,
        triggerId: identity.triggerId,
      });
      tickHandlers.set(jobId, async () => {
        await fire({ firedAt: new Date().toISOString() });
      });
      const queue = deps.queueManager.getQueue<BuiltinTriggerTickPayload>(
        BUILTIN_TRIGGER_QUEUE,
      );
      await queue.scheduleRecurring({
        data: { jobId },
        options: {
          jobId,
          intervalSeconds: config.intervalSeconds,
          // Delay the first fire by the interval so an operator doesn't
          // see a tick the instant they save the automation.
          startDelay: config.intervalSeconds,
        },
      });
      logger.debug(
        `Scheduled time.interval trigger for automation ${identity.automationId}: every ${config.intervalSeconds}s`,
      );
      return async () => {
        tickHandlers.delete(jobId);
        await queue.cancelRecurring({ jobId });
      };
    },
  });
}

// ─── Public registry helper ────────────────────────────────────────────

/**
 * Construct the built-in triggers and register them through the provided
 * callback (which the automation-backend init phase passes straight into
 * the trigger registry).
 */
export function registerBuiltinTriggers(args: {
  queueManager: QueueManager;
  pluginMetadata: PluginMetadata;
  registerTrigger: (trigger: DefinedTrigger, metadata: PluginMetadata) => void;
}): void {
  const deps: BuiltinTriggerDeps = { queueManager: args.queueManager };
  args.registerTrigger(createTimeCronTrigger(deps), args.pluginMetadata);
  args.registerTrigger(createTimeIntervalTrigger(deps), args.pluginMetadata);
  for (const trigger of createProblemTriggers()) {
    args.registerTrigger(trigger, args.pluginMetadata);
  }
}

/**
 * Test-only helper — exported so the test file can verify the
 * module-scoped map is empty between test cases.
 */
export function _resetBuiltinTriggerTickHandlersForTests(): void {
  tickHandlers.clear();
}
