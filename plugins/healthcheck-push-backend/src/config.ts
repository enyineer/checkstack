import { z } from "zod";
import { field, configNumber } from "@checkstack/common";
import { MAX_TIMEOUT_MS } from "@checkstack/backend-api";
import { baseStrategyConfigSchema } from "@checkstack/healthcheck-backend-api";
import { cronParseProblem, timezoneProblem } from "./schedule";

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
      .duration({
        label: "Expected every",
        storedAs: "min",
        presets: ["5m", "15m", "1h", "6h", "1d"],
        min: "1m",
        max: "30d",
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
      .duration({
        label: "Grace period",
        storedAs: "s",
        presets: ["1m", "5m", "15m", "1h"],
        max: "7d",
        integer: true,
        description:
          "How long after the expected time the call may still arrive before the check turns unhealthy.",
        order: 50,
      })
      .default(300),
    alertBeforeFirstPing: field
      .boolean({
        label: "Alert if no call arrives in the first window",
        description:
          "Off (default): a new URL waits for the first call and nothing is overdue before it. On: the clock starts when the URL is created.",
        order: 55,
      })
      .default(false),
    expectStartPing: field
      .boolean({
        label: "Expect a start ping",
        description:
          "The job calls /start when it begins and finishes with a normal call. Checkstack then measures the run time and notices a run that hangs.",
        order: 60,
      })
      .default(false),
    maxRunSeconds: field
      .duration({
        label: "Longest run",
        storedAs: "s",
        presets: ["5m", "30m", "1h", "6h"],
        min: "1s",
        max: "7d",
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
