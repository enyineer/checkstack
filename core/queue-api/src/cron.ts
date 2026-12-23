import parser from "cron-parser";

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
  return parser
    .parseExpression(cronPattern, { currentDate: after })
    .next()
    .toDate();
}
