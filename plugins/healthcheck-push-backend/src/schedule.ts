import { parseCron } from "@checkstack/queue-api";
import { extractErrorMessage } from "@checkstack/common";

/**
 * Deadline arithmetic of a push check. Pure: every function takes the clock as
 * an argument, so DST, grace and the missed-window advance are unit-testable.
 *
 * A DEADLINE is when the next call is due at the latest: the expected time plus
 * the grace period. A ping is "late" only once its deadline passed.
 */

/** The part of a push config the schedule needs. */
export interface ScheduleConfig {
  schedule: "interval" | "cron";
  everyMinutes: number;
  cron?: string | undefined;
  timezone: string;
  graceSeconds: number;
  expectStartPing: boolean;
  maxRunSeconds: number;
}

const MINUTE_MS = 60_000;

/** A readable problem with a cron expression, or undefined when it parses. */
export function cronParseProblem({
  expression,
}: {
  expression: string;
}): string | undefined {
  const fields = expression.trim().split(/\s+/);
  if (fields.length !== 5) {
    return "Use five fields: minute, hour, day of month, month, day of week.";
  }
  try {
    parseCron({ cronPattern: expression.trim(), timezone: "UTC" });
    return undefined;
  } catch (error) {
    return `Not a valid cron expression: ${extractErrorMessage(error)}`;
  }
}

/** A readable problem with an IANA time zone, or undefined when it is known. */
export function timezoneProblem({
  timezone,
}: {
  timezone: string;
}): string | undefined {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: timezone });
    return undefined;
  } catch {
    return `Unknown time zone "${timezone}". Use an IANA name such as Europe/Berlin or UTC.`;
  }
}

/** The first cron occurrence STRICTLY after `after`, in the config's time zone. */
export function nextCronOccurrence({
  expression,
  timezone,
  after,
}: {
  expression: string;
  timezone: string;
  after: Date;
}): Date {
  return parseCron({ cronPattern: expression.trim(), after, timezone }).next();
}

function graceMs(config: ScheduleConfig): number {
  return config.graceSeconds * 1000;
}

/**
 * The deadline for the call that follows a finish ping (or a fresh endpoint)
 * at `from`: an interval check expects the next call `everyMinutes` later; a
 * cron check expects it at the next cron occurrence. The grace period is added
 * to both.
 */
export function deadlineAfter({
  config,
  from,
}: {
  config: ScheduleConfig;
  from: Date;
}): Date {
  if (config.schedule === "cron") {
    const occurrence = nextCronOccurrence({
      expression: config.cron ?? "",
      timezone: config.timezone,
      after: from,
    });
    return new Date(occurrence.getTime() + graceMs(config));
  }
  return new Date(from.getTime() + config.everyMinutes * MINUTE_MS + graceMs(config));
}

/** The deadline of a run announced by a start ping at `startedAt`. */
export function runDeadline({
  config,
  startedAt,
}: {
  config: ScheduleConfig;
  startedAt: Date;
}): Date {
  return new Date(startedAt.getTime() + config.maxRunSeconds * 1000);
}

/**
 * The deadline AFTER a missed one: the first deadline strictly in the future.
 * Never backfills: after an outage the sweeper records ONE missed run per
 * check, then waits for the next real window.
 *
 * Interval checks step by `everyMinutes` from the missed deadline; cron checks
 * take the next occurrence after the later of the missed expected time and
 * `now - grace` (so the new deadline is after `now`).
 */
export function deadlineAfterMiss({
  config,
  missedDeadline,
  now,
}: {
  config: ScheduleConfig;
  missedDeadline: Date;
  now: Date;
}): Date {
  if (config.schedule === "cron") {
    const reference = Math.max(
      missedDeadline.getTime() - graceMs(config),
      now.getTime() - graceMs(config),
    );
    const occurrence = nextCronOccurrence({
      expression: config.cron ?? "",
      timezone: config.timezone,
      after: new Date(reference),
    });
    return new Date(occurrence.getTime() + graceMs(config));
  }
  const step = config.everyMinutes * MINUTE_MS;
  const behind = now.getTime() - missedDeadline.getTime();
  const steps = Math.max(1, Math.floor(behind / step) + 1);
  return new Date(missedDeadline.getTime() + steps * step);
}

/**
 * The pending deadline of an endpoint under the check's CURRENT schedule, for
 * when the schedule was edited. An unchanged schedule gives the same deadline
 * again. A window that already passed under the new schedule is not held
 * against the job: it could not know. `null`: nothing is due before the first
 * call.
 */
export function pendingDeadline({
  config,
  endpoint,
  now,
}: {
  config: ScheduleConfig & { alertBeforeFirstPing: boolean };
  endpoint: { createdAt: Date; lastPingAt: Date | null; lastStartAt: Date | null };
  now: Date;
}): Date | null {
  if (config.expectStartPing && endpoint.lastStartAt) {
    const finishBy = runDeadline({ config, startedAt: endpoint.lastStartAt });
    if (finishBy > now) return finishBy;
  }
  const from = endpoint.lastPingAt ?? (config.alertBeforeFirstPing ? endpoint.createdAt : null);
  if (!from) return null;
  const deadline = deadlineAfter({ config, from });
  return deadline > now ? deadline : deadlineAfterMiss({ config, missedDeadline: deadline, now });
}

/**
 * The expected gap between two calls in seconds: the interval, or for a cron
 * schedule the distance between the next two occurrences. At least 1 second.
 */
export function expectedGapSeconds({
  config,
  from = new Date(),
}: {
  config: ScheduleConfig;
  from?: Date;
}): number {
  if (config.schedule !== "cron") return Math.max(1, config.everyMinutes * 60);
  const first = nextCronOccurrence({
    expression: config.cron ?? "",
    timezone: config.timezone,
    after: from,
  });
  const second = nextCronOccurrence({
    expression: config.cron ?? "",
    timezone: config.timezone,
    after: first,
  });
  return Math.max(1, Math.round((second.getTime() - first.getTime()) / 1000));
}

/** A sentence for the missed run: what was expected and what happened. */
export function describeMiss({
  config,
  deadline,
  startedAt,
}: {
  config: ScheduleConfig;
  deadline: Date;
  startedAt: Date | null;
}): string {
  const grace =
    config.graceSeconds > 0 ? ` (plus a ${formatSeconds(config.graceSeconds)} grace period)` : "";
  if (startedAt) {
    return `The job started at ${startedAt.toISOString()} but did not finish within ${formatSeconds(config.maxRunSeconds)}.`;
  }
  if (config.schedule === "cron") {
    return `No call arrived by ${deadline.toISOString()}${grace}. Expected on schedule "${config.cron}" (${config.timezone}).`;
  }
  return `No call arrived by ${deadline.toISOString()}${grace}. Expected every ${formatMinutes(config.everyMinutes)}.`;
}

function formatMinutes(minutes: number): string {
  if (minutes % 1440 === 0) return `${minutes / 1440} day${minutes === 1440 ? "" : "s"}`;
  if (minutes % 60 === 0) return `${minutes / 60} hour${minutes === 60 ? "" : "s"}`;
  return `${minutes} minute${minutes === 1 ? "" : "s"}`;
}

function formatSeconds(seconds: number): string {
  if (seconds % 3600 === 0) return `${seconds / 3600} hour${seconds === 3600 ? "" : "s"}`;
  if (seconds % 60 === 0) return `${seconds / 60} minute${seconds === 60 ? "" : "s"}`;
  return `${seconds} second${seconds === 1 ? "" : "s"}`;
}
