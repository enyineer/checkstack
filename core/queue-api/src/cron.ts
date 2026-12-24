import { CronExpressionParser } from "cron-parser";

/**
 * Reads a cron pattern; `next()` steps through its matches after `after`, in
 * `timezone` (default: the server's). Throws for a pattern that does not parse, and for `H`
 * (Jenkins' "some minute of the hour"): the parser would pick another time on
 * every read, so the schedule would never be the same twice.
 */
export function parseCron({
  cronPattern,
  after,
  timezone,
}: {
  cronPattern: string;
  after?: Date;
  timezone?: string;
}): { next: () => Date } {
  const fields = cronPattern.trim().split(/\s+/);
  if (fields.some((field) => /(^|,)H/.test(field))) {
    throw new Error("Invalid characters, got value: H");
  }
  const expression = CronExpressionParser.parse(cronPattern, {
    currentDate: after,
    tz: timezone,
  });
  return { next: () => expression.next().toDate() };
}

/**
 * The next time a cron pattern matches after `after`, in the server's time zone
 * (which is what the queue contract asks for). Throws for a pattern that does
 * not parse. For backends whose broker has no schedules of its own.
 */
export function nextCronRun({
  cronPattern,
  after = new Date(),
}: {
  cronPattern: string;
  after?: Date;
}): Date {
  return parseCron({ cronPattern, after }).next();
}
