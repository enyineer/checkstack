/**
 * Notification triggers + actions registered with the Automation Platform.
 *
 * Triggers expose the new `notificationHooks.delivered` and
 * `notificationHooks.failed` events as automation entry points. The
 * hooks are fired from the shared `dispatchWithAttempt` funnel so every
 * external delivery path (subscription fan-out, transactional send,
 * future fan-outs) surfaces uniformly.
 *
 * The `notification.send` action wraps the existing `sendTransactional`
 * RPC — that endpoint is already `userType: "service"`, so the
 * dispatch engine's rpcClient can invoke it directly. Centralizing on
 * `sendTransactional` means automation-driven sends honor the same
 * per-user strategy preferences + contact resolution as code-driven
 * ones.
 */
import { notificationHooks } from "@checkstack/notification-backend-api";
import { defineArtifactType } from "@checkstack/automation-backend-api";
import { z } from "zod";
import { AUTH_USER_OPTIONS_RESOLVER } from "@checkstack/auth-common";
import type { DefinedAction, DefinedTrigger } from "@checkstack/automation-backend-api";
import { defineAction, defineTrigger, dryRunPlan, dryRunProblems } from "@checkstack/automation-backend-api";
import {
  extractErrorMessage,
  configString,
  Versioned,
  withConfigMeta,
} from "@checkstack/common";
import { NotificationApi } from "@checkstack/notification-common";


// ─── Payload schemas — match the hook payloads exactly ─────────────────

const deliveredPayloadSchema = z.object({
  notificationId: z.string(),
  strategyQualifiedId: z.string(),
  durationMs: z.number(),
  timestamp: z.string(),
});

const failedPayloadSchema = z.object({
  notificationId: z.string(),
  strategyQualifiedId: z.string(),
  errorMessage: z.string(),
  failure: z.enum(["retryable", "permanent", "recipient-gone"]).optional(),
  willRetry: z
    .boolean()
    .optional()
    .describe("True while the platform will send it again; filter on it to react to the final failure only."),
  durationMs: z.number(),
  timestamp: z.string(),
});

// ─── Triggers ──────────────────────────────────────────────────────────

export const notificationDeliveredTrigger = defineTrigger({
  id: "delivered",
  label: "Notification delivered",
  description: "Fires when an external delivery attempt succeeded",
  category: "Notifications",
  icon: "BellRing",
  payloadSchema: deliveredPayloadSchema,
  hook: notificationHooks.delivered,
  contextKey: ({ payload: p }) => p.notificationId,
});

export const notificationFailedTrigger = defineTrigger({
  id: "failed",
  label: "Notification failed",
  description: "Fires when an external delivery attempt failed",
  category: "Notifications",
  icon: "BellOff",
  payloadSchema: failedPayloadSchema,
  hook: notificationHooks.failed,
  contextKey: ({ payload: p }) => p.notificationId,
});

export const notificationTriggers: DefinedTrigger[] = [
  notificationDeliveredTrigger,
  notificationFailedTrigger,
];

// ─── Action: notification.send ─────────────────────────────────────────

const notificationSendConfigSchema = z.object({
  userId: configString({
    "x-options-resolver": AUTH_USER_OPTIONS_RESOLVER.id,
    "x-searchable": true,
    "x-help": {
      summary: "The person who receives the notification.",
      details:
        "Pick a user, or switch to a template to notify someone from the event, such as the person who caused it. The value must be a user id, not an email address or a name.",
      example: "{{ trigger.actor.id }}",
    },
  })
    .min(1)
    .max(200)
    .describe("The user to notify")
    .meta({ title: "User" }),
  title: z.string().min(1).max(200).describe("Notification title"),
  body: configString({
    "x-help": {
      summary: "The message text, written in markdown.",
      details:
        "Use {{ }} templates to include details from the event so the reader does not have to open Checkstack to understand it.",
      example: "**{{ trigger.payload.title }}** is now {{ trigger.payload.status }}.",
    },
  })
    .min(1)
    .max(10_000)
    .describe("Notification body (supports markdown)"),
  importance: withConfigMeta({
    schema: z.enum(["info", "warning", "critical"]),
    meta: {
      "x-enum-labels": {
        info: { label: "Info" },
        warning: { label: "Warning" },
        critical: { label: "Critical", description: "May bypass quiet hours when the user allows it." },
      },
      "x-help": {
        summary: "How urgent the notification is. Leave empty for info.",
        details:
          "Only critical is sent straight away during a user's quiet hours or digest schedule, and only when that user allows critical notifications to bypass them.",
        example: "warning",
      },
    },
  })
    .optional()
    .describe("Severity; defaults to 'info'"),
  actionLabel: configString({
    "x-help": {
      summary: "Text of a button that opens a link from the notification.",
      details: "Set it together with the action URL; one without the other shows no button.",
      example: "Open incident",
    },
  })
    .max(100)
    .optional()
    .describe("Label of the action button"),
  actionUrl: configString({
    "x-help": {
      summary: "Where the button goes, as a full URL.",
      details:
        "Usually built with a template from the event. Set it together with the action label; one without the other shows no button.",
      example: "https://status.example.com/incidents/{{ trigger.payload.incidentId }}",
    },
  })
    .max(2048)
    .optional()
    .describe("Where the action button leads"),
});

export type NotificationSendConfig = z.infer<
  typeof notificationSendConfigSchema
>;

// ─── Artifact type ─────────────────────────────────────────────────────

const notificationSendArtifactSchema = z.object({
  userId: z.string(),
  deliveredCount: z
    .number()
    .describe("Number of channels that delivered or hold the message for later"),
  results: z.array(
    z.object({
      strategyId: z.string(),
      success: z.boolean(),
      held: z.boolean().optional(),
      error: z.string().optional(),
    }),
  ),
});

export const notificationSendArtifactType = defineArtifactType({
  id: "send_result",
  label: "Notification send result",
  description:
    "On which channels the notification arrived",
  schema: notificationSendArtifactSchema,
});

// ─── Action: notification.send ─────────────────────────────────────────

/**
 * Sends a transactional notification via `sendTransactional` through the run's
 * `rpcClient` (the automation's `runAs` service account). Same strategy
 * fan-out + per-attempt persistence + delivered/failed hook emission as a
 * code-driven send. The service account must hold `notification.send`.
 */
/**
 * The exact `sendTransactional` input for a config. Shared by `execute` and
 * `dryRun` so the dry-run payload cannot drift from the real send.
 */
export function planNotificationSend({
  config,
}: {
  config: NotificationSendConfig;
}) {
  const action =
    config.actionLabel && config.actionUrl
      ? { label: config.actionLabel, url: config.actionUrl }
      : undefined;
  return {
    userId: config.userId,
    // An automation is no reason to wake somebody up: their quiet hours and
    // digests apply like for any other notification.
    delivery: "scheduled" as const,
    notification: {
      title: config.title,
      body: config.body,
      importance: config.importance,
      action,
    },
  };
}

export const notificationSendAction = defineAction({
  id: "send",
  label: "Send notification",
  description:
    "Sends a notification to one person, on every channel they have turned on. Their quiet hours and digests apply",
  category: "Notifications",
  icon: "BellRing",
  config: new Versioned({
    version: 1,
    schema: notificationSendConfigSchema,
  }),
  produces: notificationSendArtifactType,
  // Sends nothing and persists no attempt: validates the input and shows the
  // exact `sendTransactional` input. The recipient's existence is not checked:
  // the user directory is not readable by a service account.
  dryRun: async ({ config }) => {
    const problems: string[] = [];
    if (config.userId.trim().length === 0) {
      problems.push("No recipient: choose a person.");
    }
    if ((config.actionLabel && !config.actionUrl) || (!config.actionLabel && config.actionUrl)) {
      problems.push(
        "Set the button text and the button link together, or the button is left out.",
      );
    }
    if (problems.length > 0) return dryRunProblems({ problems });
    return dryRunPlan({
      summary: `Would send "${config.title}" (${config.importance ?? "info"}) to user ${config.userId} on the channels they have turned on.`,
      payload: planNotificationSend({ config }),
      externalId: config.userId,
      artifact: { userId: config.userId, deliveredCount: 0, results: [] },
    });
  },
  execute: async ({ config, logger, rpcClient }) => {
    const notificationClient = rpcClient.forPlugin(NotificationApi);
    try {
      const result = await notificationClient.sendTransactional(
        planNotificationSend({ config }),
      );
      logger.info(
        `Automation sent notification to ${config.userId} (${result.deliveredCount} delivered or held for later)`,
      );
      return {
        ok: result.deliveredCount > 0,
        // No single externalId — but recording the user keeps the
        // run-detail UI useful when there are several send steps.
        externalId: config.userId,
        artifact: {
          userId: config.userId,
          deliveredCount: result.deliveredCount,
          results: result.results,
        },
      };
    } catch (error) {
      const message = extractErrorMessage(error);
      logger.error(`Notification send failed: ${message}`);
      return { ok: false, error: message };
    }
  },
});

export const notificationActions: DefinedAction[] = [
  notificationSendAction,
];
