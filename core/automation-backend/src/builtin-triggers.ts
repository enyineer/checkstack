/**
 * Built-in triggers shipped by automation-backend itself:
 *
 *   - `automation.cron` — a recurring queue job on a cron pattern.
 *   - `automation.interval` — a recurring queue job on a fixed interval.
 *
 * (The polling `template` trigger was removed in the reactive engine —
 * §7. Its real cases are covered reactively by the `numeric_state` /
 * `state` triggers + conditions, which wake on `ENTITY_CHANGED` instead of
 * re-evaluating on a timer.)
 *
 * Nothing of them lives in a process. The schedules are recurring jobs of one
 * shared queue, one per (automation, trigger), and their job id names both.
 * {@link createTimeTriggerScheduler} brings them in line with the enabled
 * automations in the database: at boot, when an automation changes, and once a
 * minute (an instance of an older release cancels them when it shuts down). A
 * tick is handled by whichever instance gets it: it reads the automation the id
 * names and starts a run of that one.
 */
import { z } from "zod";
import {
  cronTimezone,
  type Queue,
  type RecurringSchedule,
} from "@checkstack/queue-api";
import {
  extractErrorMessage,
  type PluginMetadata,
  Versioned,
  type Logger,
} from "@checkstack/common";
import { createProblemTriggers } from "./problem-triggers";
import type { ProblemGateReader } from "@checkstack/problems-backend-api";

import {
  defineTrigger,
  makeEntityDrivenTriggerSetup,
  type DefinedTrigger,
  type DefinedTriggerOf,
} from "@checkstack/automation-backend-api";

// ─── Shared queue plumbing ─────────────────────────────────────────────

export const BUILTIN_TRIGGER_QUEUE = "automation-builtin-triggers";

export const BuiltinTriggerTickPayloadSchema = z.object({
  /** The schedule's `jobId`, see {@link timeTriggerJobId}. */
  jobId: z.string(),
});
export type BuiltinTriggerTickPayload = z.infer<
  typeof BuiltinTriggerTickPayloadSchema
>;

type TimeTriggerKind = "cron" | "interval";

const TIME_TRIGGER_PREFIX = "builtin:";

/** PERSISTED: the key of the recurring job in the queue backend. */
export function timeTriggerJobId({
  kind,
  automationId,
  triggerId,
}: {
  kind: TimeTriggerKind;
  automationId: string;
  triggerId: string;
}): string {
  return `${TIME_TRIGGER_PREFIX}${kind}:${automationId}:${triggerId}`;
}

export function parseTimeTriggerJobId({ jobId }: { jobId: string }):
  | { kind: TimeTriggerKind; automationId: string; triggerId: string }
  | undefined {
  // An automation id has no colon; a trigger id is whatever the operator typed.
  const match = /^builtin:(cron|interval):([^:]+):(.+)$/s.exec(jobId);
  if (!match) return undefined;
  return {
    kind: match[1] === "cron" ? "cron" : "interval",
    automationId: match[2]!,
    triggerId: match[3]!,
  };
}

/** Which automation each schedule starts, for the list of jobs. */
export function nameTimeSchedules({
  scheduleIds,
  automations,
}: {
  scheduleIds: readonly string[];
  automations: ReadonlyArray<{ id: string; name: string }>;
}): ReadonlyMap<string, string> {
  const names = new Map(automations.map(({ id, name }) => [id, name]));
  const named = new Map<string, string>();
  for (const scheduleId of scheduleIds) {
    const automationId = parseTimeTriggerJobId({ jobId: scheduleId })?.automationId;
    const name = automationId === undefined ? undefined : names.get(automationId);
    if (name) named.set(scheduleId, name);
  }
  return named;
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
    .describe(
      "Cron expression, read in the server's time zone (e.g. `*/5 * * * *`)",
    ),
});

const timeTickPayloadSchema = z.object({
  firedAt: z.string().describe("ISO timestamp of when the tick fired"),
});

const cronConfig = new Versioned({ version: 1, schema: cronConfigSchema });

export type TimeCronConfig = z.infer<typeof cronConfigSchema>;
export type TimeTickPayload = z.infer<typeof timeTickPayloadSchema>;

export function createTimeCronTrigger(): DefinedTriggerOf<
  TimeTickPayload,
  TimeCronConfig
> {
  return defineTrigger({
    id: TIME_CRON_TRIGGER_ID,
    label: "Cron schedule",
    description:
      "Fires on a recurring cron pattern. Use for daily reports, periodic reconciliation, etc.",
    category: "Time",
    icon: "Clock",
    payloadSchema: timeTickPayloadSchema,
    config: cronConfig,
    // Fired by the schedules, not by a listener in this process.
    setup: makeEntityDrivenTriggerSetup<TimeTickPayload, TimeCronConfig>(),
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

const intervalConfig = new Versioned({
  version: 1,
  schema: intervalConfigSchema,
});

export type TimeIntervalConfig = z.infer<typeof intervalConfigSchema>;

export function createTimeIntervalTrigger(): DefinedTriggerOf<
  TimeTickPayload,
  TimeIntervalConfig
> {
  return defineTrigger({
    id: TIME_INTERVAL_TRIGGER_ID,
    label: "Interval",
    description: "Fires on a fixed time interval (seconds).",
    category: "Time",
    icon: "Timer",
    payloadSchema: timeTickPayloadSchema,
    config: intervalConfig,
    setup: makeEntityDrivenTriggerSetup<TimeTickPayload, TimeIntervalConfig>(),
  });
}

// ─── Schedules ─────────────────────────────────────────────────────────

/** An enabled automation, as far as its time triggers are concerned. */
export interface TimeTriggerAutomation {
  id: string;
  definition: {
    triggers: ReadonlyArray<{ id?: string; event: string; config?: unknown }>;
  };
}

export interface TimeTriggerScheduler {
  /** Bring every schedule in line with the enabled automations. */
  reconcileAll(): Promise<void>;
  /** The same for one automation, after it changed. */
  reconcile(args: { automationId: string }): Promise<void>;
}

export function createTimeTriggerScheduler({
  queue,
  pluginMetadata,
  listEnabled,
  triggerIdOf,
  logger,
}: {
  queue: Pick<
    Queue<BuiltinTriggerTickPayload>,
    | "scheduleRecurring"
    | "cancelRecurring"
    | "listRecurringJobs"
    | "getRecurringJobDetails"
  >;
  pluginMetadata: PluginMetadata;
  listEnabled: () => Promise<TimeTriggerAutomation[]>;
  /** The id of a trigger declaration (given, or derived from its event). */
  triggerIdOf: (
    trigger: TimeTriggerAutomation["definition"]["triggers"][number],
  ) => string;
  logger: Logger;
}): TimeTriggerScheduler {
  const cronEvent = `${pluginMetadata.pluginId}.${TIME_CRON_TRIGGER_ID}`;
  const intervalEvent = `${pluginMetadata.pluginId}.${TIME_INTERVAL_TRIGGER_ID}`;

  // A cron trigger has no time zone of its own: its pattern is read on the
  // server's clock, unlike the platform's own jobs, which run in UTC.
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;

  const wantedSchedules = async () => {
    const wanted = new Map<string, RecurringSchedule>();
    for (const { id: automationId, definition } of await listEnabled()) {
      for (const trigger of definition.triggers) {
        if (trigger.event !== cronEvent && trigger.event !== intervalEvent) {
          continue;
        }
        const isCron = trigger.event === cronEvent;
        const triggerId = triggerIdOf(trigger);
        const rawData = trigger.config ?? {};
        try {
          // The parsed config is exactly the schedule: `{ cronPattern }` or
          // `{ intervalSeconds }`.
          const schedule = isCron
            ? await cronConfig.parseStoredAssumingV1({ rawData })
            : await intervalConfig.parseStoredAssumingV1({ rawData });
          wanted.set(
            timeTriggerJobId({
              kind: isCron ? "cron" : "interval",
              automationId,
              triggerId,
            }),
            schedule,
          );
        } catch (error) {
          logger.warn(
            `Time trigger '${triggerId}' of automation ${automationId} has an invalid configuration and does not run: ${extractErrorMessage(error)}`,
          );
        }
      }
    }
    return wanted;
  };

  const reconcileJobs = async ({
    includes,
  }: {
    includes: (jobId: string) => boolean;
  }) => {
    const [wanted, existing] = await Promise.all([
      wantedSchedules(),
      queue.listRecurringJobs(),
    ]);
    for (const jobId of existing) {
      if (!jobId.startsWith(TIME_TRIGGER_PREFIX) || !includes(jobId)) continue;
      if (!wanted.has(jobId)) await queue.cancelRecurring({ jobId });
    }
    for (const [jobId, schedule] of wanted) {
      if (!includes(jobId)) continue;
      const current = await queue.getRecurringJobDetails({ jobId });
      if (
        current &&
        current.cronPattern === schedule.cronPattern &&
        current.timezone === cronTimezone({ ...schedule, timezone }) &&
        current.intervalSeconds === schedule.intervalSeconds
      ) {
        continue;
      }
      try {
        await queue.scheduleRecurring({
          data: { jobId },
          options:
            schedule.cronPattern === undefined
              ? {
                  jobId,
                  intervalSeconds: schedule.intervalSeconds,
                  // Delay the first fire by the interval so an operator doesn't
                  // see a tick the instant they save the automation.
                  startDelay: schedule.intervalSeconds,
                }
              : { jobId, cronPattern: schedule.cronPattern, timezone },
        });
      } catch (error) {
        logger.warn(
          `Time trigger ${jobId} could not be scheduled: ${extractErrorMessage(error)}`,
        );
      }
    }
  };

  return {
    reconcileAll: () => reconcileJobs({ includes: () => true }),
    reconcile: ({ automationId }) =>
      reconcileJobs({
        includes: (jobId) =>
          parseTimeTriggerJobId({ jobId })?.automationId === automationId,
      }),
  };
}

/**
 * Handle one tick, on whichever instance received it. `fire` starts the run and
 * says whether the automation still wants it; a schedule nobody wants anymore
 * is canceled.
 */
export async function runTimeTriggerTick({
  jobId,
  now = new Date(),
  pluginMetadata,
  fire,
  cancel,
  logger,
}: {
  jobId: string;
  now?: Date;
  pluginMetadata: PluginMetadata;
  fire: (args: {
    automationId: string;
    triggerId: string;
    qualifiedEventId: string;
    triggerPayload: TimeTickPayload;
  }) => Promise<boolean>;
  cancel: (args: { jobId: string }) => Promise<void>;
  logger: Logger;
}): Promise<void> {
  const parsed = parseTimeTriggerJobId({ jobId });
  const fired =
    parsed !== undefined &&
    (await fire({
      automationId: parsed.automationId,
      triggerId: parsed.triggerId,
      qualifiedEventId: `${pluginMetadata.pluginId}.${parsed.kind === "cron" ? TIME_CRON_TRIGGER_ID : TIME_INTERVAL_TRIGGER_ID}`,
      triggerPayload: { firedAt: now.toISOString() },
    }));
  if (fired) return;
  logger.debug(`Canceling the schedule ${jobId}: its automation is gone or disabled`);
  await cancel({ jobId });
}

// ─── Public registry helper ────────────────────────────────────────────

/**
 * Construct the built-in triggers and register them through the provided
 * callback (which the automation-backend init phase passes straight into
 * the trigger registry).
 */
export function registerBuiltinTriggers(args: {
  pluginMetadata: PluginMetadata;
  registerTrigger: (trigger: DefinedTrigger, metadata: PluginMetadata) => void;
  /** Who may read the problems the problem triggers tell about. */
  problemGates: ProblemGateReader;
}): void {
  args.registerTrigger(createTimeCronTrigger(), args.pluginMetadata);
  args.registerTrigger(createTimeIntervalTrigger(), args.pluginMetadata);
  for (const trigger of createProblemTriggers({ gates: args.problemGates })) {
    args.registerTrigger(trigger, args.pluginMetadata);
  }
}
