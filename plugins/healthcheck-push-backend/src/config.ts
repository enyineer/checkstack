import { z } from "zod";
import { field } from "@checkstack/common";
import { configNumber, MAX_TIMEOUT_MS } from "@checkstack/backend-api";
import { baseStrategyConfigSchema } from "@checkstack/healthcheck-backend-api";
import { cronParseProblem, timezoneProblem } from "./schedule";

/** Longest expected gap between pings: 30 days, in minutes. */
const MAX_EVERY_MINUTES = 30 * 24 * 60;
/** Longest grace period or run: 7 days, in seconds. */
const MAX_SECONDS = 7 * 24 * 3600;

/**
 * Strategy config of a push check: WHEN a ping is expected, how late it may
 * be, and whether the job also announces its start (so its run time is
 * measured and a hung run is caught).
 */
export const pushConfigSchema = baseStrategyConfigSchema
  .extend({
    // A push check never connects anywhere, so the base `timeout` has no
    // meaning here; it stays (the strategy contract requires it) but is hidden.
    timeout: configNumber({ "x-hidden": true })
      .int()
      .min(100)
      .max(MAX_TIMEOUT_MS)
      .default(30_000)
      .describe("Not used: a push check is never probed."),
    schedule: field
      .enum(["interval", "cron"], {
        label: "Expected schedule",
        description: "How you tell Checkstack when your job should call.",
        labels: {
          interval: {
            label: "At a regular interval",
            description: "The job calls at a regular interval.",
          },
          cron: {
            label: "Cron expression",
            description: "The job calls on a cron schedule, in a time zone.",
          },
        },
        style: "segmented",
        order: 10,
      })
      .default("interval"),
    everyMinutes: field
      .number({
        label: "Expected every",
        unit: "minutes",
        min: 1,
        max: MAX_EVERY_MINUTES,
        integer: true,
        description: "The longest gap between two calls (plus the grace period).",
        hiddenWhen: { schedule: ["cron"] },
        order: 20,
      })
      .default(60),
    cron: field
      .text({
        label: "Cron expression",
        placeholder: "0 2 * * *",
        maxLength: 120,
        description:
          "Five fields: minute, hour, day of month, month, day of week. For example 0 2 * * * is every day at 02:00.",
        hiddenWhen: { schedule: ["interval"] },
        order: 30,
      })
      .optional(),
    timezone: field
      .text({
        label: "Time zone",
        placeholder: "Europe/Berlin",
        maxLength: 64,
        description:
          "IANA time zone the cron expression is read in. Daylight saving time is followed.",
        hiddenWhen: { schedule: ["interval"] },
        order: 40,
      })
      .default("UTC"),
    graceSeconds: field
      .number({
        label: "Grace period",
        unit: "seconds",
        min: 0,
        max: MAX_SECONDS,
        integer: true,
        description:
          "How long after the expected time the call may still arrive before the check turns unhealthy.",
        order: 50,
      })
      .default(300),
    expectStartPing: field
      .boolean({
        label: "Expect a start ping",
        description:
          "The job calls /start when it begins and finishes with a normal call. Checkstack then measures the run time and notices a run that hangs.",
        order: 60,
      })
      .default(false),
    maxRunSeconds: field
      .number({
        label: "Longest run",
        unit: "seconds",
        min: 1,
        max: MAX_SECONDS,
        integer: true,
        description:
          "Only with a start ping: how long the job may run before it counts as hung.",
        order: 70,
      })
      .default(3600),
  })
  .superRefine((config, ctx) => {
    if (config.schedule !== "cron") return;
    const cronProblem = config.cron
      ? cronParseProblem({ expression: config.cron })
      : "Enter a cron expression.";
    if (cronProblem) {
      ctx.addIssue({ code: "custom", path: ["cron"], message: cronProblem });
    }
    const zoneProblem = timezoneProblem({ timezone: config.timezone });
    if (zoneProblem) {
      ctx.addIssue({ code: "custom", path: ["timezone"], message: zoneProblem });
    }
  });

export type PushConfig = z.infer<typeof pushConfigSchema>;
