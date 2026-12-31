import {
  plainTextMessageFormat,
  type NotificationDeliveryResult,
  type NotificationInteractionHandler,
  type NotificationSendContext,
  type NotificationStrategy,
} from "@checkstack/notification-backend-api";
import { z } from "zod";
import {
  defineForm,
  extractErrorMessage,
  field,
  Versioned,
} from "@checkstack/common";
import {
  phoneProviderAlertType,
} from "@checkstack/voice-common";
import {
  buildCallFacts,
  buildCallVariables,
  isDialable,
  normalizeAddress,
} from "./call-variables";
import type { CallService } from "./call-service";
import { VOICE_STRATEGY_QUALIFIED_ID } from "@checkstack/voice-backend-api";
export { VOICE_STRATEGY_QUALIFIED_ID } from "@checkstack/voice-backend-api";
import { createHash } from "node:crypto";

/** The strategy id; qualified with the plugin id it is {@link VOICE_STRATEGY_QUALIFIED_ID}. */
export const VOICE_STRATEGY_ID = "voice";

/**
 * The channel has no organization setting: the language of a call is the
 * language of the call flow it runs. (An earlier `locale` setting could only
 * ever be English; a stored value is ignored.)
 */
const strategyConfigSchema = z.object({});
type VoiceStrategyConfig = z.infer<typeof strategyConfigSchema>;

const userConfigSchema = defineForm(
  z.object({
    phoneNumber: field.ui(
      z
        .string()
        .min(3)
        .max(320)
        .transform((value) => normalizeAddress({ address: value }))
        .refine((value) => isDialable({ address: value }), {
          message: "Use international form (+491512345678) or a sip: address",
        }),
      {
        label: "Phone number or SIP address",
        description: "Where Checkstack calls you",
        placeholder: "+491512345678",
        help: {
          summary:
            "Your number in international form, starting with + and the country code, or a SIP address like sip:you@pbx.example.com.",
        },
        section: "number",
      },
    ),
    timeZone: field
      .timeZone({
        label: "Time zone",
        description:
          "Your IANA time zone, such as Europe/Berlin. The phone call assistant tells times in it.",
        section: "number",
      })
      .optional(),
  }),
  {
    sections: [
      {
        id: "number",
        title: "Your number",
        description: "The number or SIP address Checkstack calls.",
      },
    ],
  },
).schema;
type VoiceUserConfig = z.infer<typeof userConfigSchema>;

const userInstructions = `
## Get called by Checkstack

Enter the number Checkstack should call, in international form (for example \`+491512345678\`) or as a SIP address (\`sip:you@pbx.example.com\`).

Set your **time zone** too, so that the phone call assistant can tell you local times. Without it, it says how long ago something happened.

When you answer you hear what happened and which keys you can press (for example, **1** to acknowledge). Pressing the acknowledge key acknowledges in Checkstack exactly like the Acknowledge button in chat.

> **Note**: Calls only work once an administrator has chosen and configured a phone provider.
`.trim();

/**
 * The voice channel has no inbound webhook (the key press arrives through the
 * provider, not an HTTP callback), but declaring `interactions` is what makes
 * the platform mint an acknowledge handle for the message. So it is "enabled"
 * for the platform and answers 404 to any HTTP request.
 */
const acknowledgeHandle: NotificationInteractionHandler<VoiceStrategyConfig> = {
  isEnabled: () => true,
  handle: async () => ({
    kind: "respond",
    response: { status: 404, body: "Not found" },
  }),
};

/** A stable call id per (notification, person): a retried delivery never dials twice (a redial is the call service's decision). */
export function callIdFor({
  notificationId,
  userId,
}: {
  notificationId: string | undefined;
  userId: string;
}): string | undefined {
  if (!notificationId) return undefined;
  const hash = createHash("sha256")
    .update(`${notificationId}:${userId}`)
    .digest("hex");
  return `n-${hash.slice(0, 40)}`;
}

export function createVoiceStrategy({
  callService,
  instanceName,
}: {
  callService: Pick<CallService, "requestCall">;
  instanceName: () => string;
}): NotificationStrategy<VoiceStrategyConfig, VoiceUserConfig> {
  return {
    id: VOICE_STRATEGY_ID,
    label: "Phone call",
    description:
      "Call you and let you act with a key press (press 1 to acknowledge)",
    icon: "PhoneCall",
    config: new Versioned({ version: 1, schema: strategyConfigSchema }),
    // A call is read aloud by the call flow; the platform's markdown body is
    // flattened to plain text.
    messageFormat: plainTextMessageFormat,
    // A page ("urgency: page") takes the intrusive route of a phone call, and
    // the key press acknowledges through the interactions handler.
    capabilities: { interactions: true, urgentPage: true },
    // A call interrupts: unless its owner widens it, the phone rings only for
    // on-call alerts.
    defaultFilter: { send: "on-call", minImportance: "info", includeRecoveries: false },
    contactResolution: { type: "user-config", field: "phoneNumber" },
    userConfig: new Versioned({ version: 1, schema: userConfigSchema }),
    userInstructions,
    interactions: acknowledgeHandle,
    // Never announce broken phone calls by a phone call: it would fail, and
    // hide the alert behind failed calls. Every other channel delivers it.
    acceptsAlertType: ({ alertType }) => alertType !== phoneProviderAlertType.id,

    async send(
      context: NotificationSendContext<VoiceStrategyConfig, VoiceUserConfig>,
    ): Promise<NotificationDeliveryResult> {
      const { userConfig, notification, user } = context;
      const to = userConfig?.phoneNumber;
      if (!to) {
        return {
          ok: false,
          error: "User has not saved a phone number for calls",
        };
      }
      try {
        const facts = buildCallFacts({ notification });
        const { callId } = await callService.requestCall({
          context: {
            ...(facts ? { facts } : {}),
            ...(userConfig?.timeZone
              ? { channelTimeZone: userConfig.timeZone }
              : {}),
            ...(notification.timeZone
              ? { scheduleTimeZone: notification.timeZone }
              : {}),
          },
          callId: callIdFor({
            notificationId: context.notificationId,
            userId: user.userId,
          }),
          userId: user.userId,
          to,
          variables: buildCallVariables({
            notification: {
              title: notification.title,
              importance: notification.importance,
              timestamp: notification.timestamp,
              subjects: notification.subjects,
              fields: notification.fields,
            },
            instanceName: instanceName(),
          }),
          notificationId: context.notificationId,
          // The flow an escalation step asked for (oncall paging sets it on the
          // payload); absent, the usual team/global default resolution applies.
          requestedFlowId: notification.callFlowId,
          teamId: notification.teamId,
          ackActionId: notification.interactive?.acknowledge?.actionId,
          strategyQualifiedId: VOICE_STRATEGY_QUALIFIED_ID,
        });
        // Only queued so far: `call-report` tells how the call went.
        return { ok: true, pending: true, externalId: callId };
      } catch (error) {
        return {
          ok: false,
          error: `Failed to place the call: ${extractErrorMessage(error)}`,
        };
      }
    },
  };
}
