/**
 * Built-in actions shipped by automation-backend itself.
 *
 * Two actions, intentionally minimal:
 *
 *   - `log` — write a single line to the run logger. No artifact, no
 *     external delivery. The cheapest "I want to see something happened
 *     here" primitive, useful inside `choose`/`parallel` branches as a
 *     no-op placeholder until the operator wires the real action.
 *
 *   - `notify_user` — send a transactional notification to a specific
 *     user via the existing service-mode `NotificationApi.sendTransactional`
 *     RPC. Same delivery path as the integration plugin's
 *     `notification.send`; this one ships in the core automation
 *     catalog so an operator gets a built-in "notify a user" action
 *     even on a minimal install where the notification integration
 *     plugin hasn't been added.
 */
import { defineAction, defineArtifactType } from "@checkstack/automation-backend-api";
import { z } from "zod";
import { AUTH_USER_OPTIONS_RESOLVER } from "@checkstack/auth-common";
import {
  extractErrorMessage,
  configString,
  Versioned,
  withConfigMeta,
} from "@checkstack/common";
import { NotificationApi } from "@checkstack/notification-common";

import { dryRunPlan, dryRunProblems } from "@checkstack/automation-backend-api";

// ─── log ───────────────────────────────────────────────────────────────

const logConfigSchema = z.object({
  message: configString({
    "x-help": {
      summary: "The line written to the run log when this step runs.",
      details:
        "Use {{ }} templates to record live values, which makes the log useful when you read a run later.",
      example: "Incident {{ trigger.payload.title }} is {{ trigger.payload.severity }}",
    },
  })
    .min(1)
    .max(10_000)
    .describe("Message to write to the run log"),
  level: z
    .enum(["debug", "info", "warn", "error"])
    .default("info")
    .describe("Log level — surfaces with the same severity in the run-detail UI"),
});

export const logAction = defineAction({
  id: "log",
  label: "Log message",
  description: "Write a single line to the automation run's log",
  category: "Built-in",
  icon: "FileText",
  config: new Versioned({ version: 1, schema: logConfigSchema }),
  // Writing to the run log is the only effect; a dry run states it instead.
  dryRun: async ({ config }) =>
    dryRunPlan({
      summary: `Would write a ${config.level} line to the run log.`,
      payload: { level: config.level, message: config.message },
      externalId: `would log (${config.level}): ${config.message}`,
    }),
  execute: async ({ config, logger }) => {
    logger[config.level](`[automation.log] ${config.message}`);
    return { ok: true };
  },
});

// ─── notify_user ───────────────────────────────────────────────────────

const NOTIFY_USER_ID_HELP = {
  summary: "The person who receives the notification.",
  details:
    "Pick a user, or switch to a template to notify someone from the event, such as the person who caused it. The value must be a user id, not an email address or a name.",
  example: "{{ trigger.actor.id }}",
};

const NOTIFY_BODY_HELP = {
  summary: "The message text, written in markdown.",
  details:
    "Use {{ }} templates to include details from the event so the reader does not have to open Checkstack to understand it.",
  example: "**{{ trigger.payload.title }}** is now {{ trigger.payload.status }}.",
};

const NOTIFY_IMPORTANCE_HELP = {
  summary: "How urgent the notification is. Leave empty for info.",
  details:
    "Only critical is sent straight away during a user's quiet hours or digest schedule, and only when that user allows critical notifications to bypass them.",
  example: "warning",
};

const notifyUserConfigSchema = z.object({
  userId: configString({
    "x-options-resolver": AUTH_USER_OPTIONS_RESOLVER.id,
    "x-searchable": true,
    "x-help": NOTIFY_USER_ID_HELP,
  })
    .min(1)
    .max(200)
    .describe("The user to notify")
    .meta({ title: "User" }),
  title: z.string().min(1).max(500).describe("Notification title"),
  body: configString({ "x-help": NOTIFY_BODY_HELP })
    .min(1)
    .max(20_000)
    .describe("Notification body (supports markdown)"),
  importance: withConfigMeta({
    schema: z.enum(["info", "warning", "critical"]),
    meta: {
      "x-help": NOTIFY_IMPORTANCE_HELP,
    },
  })
    .optional()
    .describe("Severity; defaults to 'info'"),
});

export type NotifyUserConfig = z.infer<typeof notifyUserConfigSchema>;

const notifyUserArtifactSchema = z.object({
  userId: z.string(),
  deliveredCount: z.number(),
  results: z.array(
    z.object({
      strategyId: z.string(),
      success: z.boolean(),
      held: z.boolean().optional(),
      error: z.string().optional(),
    }),
  ),
});

export type NotifyUserArtifact = z.infer<typeof notifyUserArtifactSchema>;

export const notifyUserArtifactType = defineArtifactType({
  id: "notify_user_result",
  label: "Notify user result",
  description:
    "On which channels the notification arrived",
  schema: notifyUserArtifactSchema,
});

/**
 * `notify_user` - send a transactional notification to a specific user.
 *
 * Calls `NotificationApi.sendTransactional` through the run's `rpcClient`,
 * which authenticates as the automation's `runAs` service account. The service
 * account therefore needs the `notification.send` access rule; without it the
 * call is refused exactly like any under-privileged caller (no god mode).
 */
/** The exact `sendTransactional` input; shared by `execute` and `dryRun`. */
export function planNotifyUser({ config }: { config: NotifyUserConfig }) {
  return {
    userId: config.userId,
    // An automation is no reason to wake somebody up: their quiet hours and
    // digests apply like for any other notification.
    delivery: "scheduled" as const,
    notification: {
      title: config.title,
      body: config.body,
      importance: config.importance,
    },
  };
}

export const notifyUserAction = defineAction({
  id: "notify_user",
  label: "Notify user",
  description: "Sends a notification to one person",
  category: "Built-in",
  icon: "BellRing",
  config: new Versioned({ version: 1, schema: notifyUserConfigSchema }),
  produces: notifyUserArtifactType,
  // Sends nothing: reports who WOULD be notified so the inputs can be checked.
  // The recipient's existence is not checked: the user directory is not
  // readable by a service account, so a bad id only surfaces on a real send.
  dryRun: async ({ config }) => {
    if (config.userId.trim().length === 0) {
      return dryRunProblems({ problems: ["No recipient: choose a person."] });
    }
    return dryRunPlan({
      summary: `Would notify user ${config.userId} ("${config.title}", ${config.importance ?? "info"}).`,
      payload: planNotifyUser({ config }),
      externalId: config.userId,
      artifact: { userId: config.userId, deliveredCount: 0, results: [] },
    });
  },
  execute: async ({ config, logger, rpcClient }) => {
    const notificationClient = rpcClient.forPlugin(NotificationApi);
    try {
      const result = await notificationClient.sendTransactional(
        planNotifyUser({ config }),
      );
      logger.info(
        `notify_user → ${config.userId} (${result.deliveredCount} delivered or held for later)`,
      );
      return {
        ok: result.deliveredCount > 0,
        externalId: config.userId,
        artifact: {
          userId: config.userId,
          deliveredCount: result.deliveredCount,
          results: result.results,
        },
      };
    } catch (error) {
      const message = extractErrorMessage(error);
      logger.error(`notify_user failed: ${message}`);
      return { ok: false, error: message };
    }
  },
});
