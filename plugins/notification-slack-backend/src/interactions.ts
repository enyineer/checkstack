import { type NotificationInteractionHandler, type NotificationInteractionHttpResponse, type NotificationInteractionOutcome } from "@checkstack/notification-backend-api";
import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";

/** Slack signs requests with a timestamp; anything older is a replay. */
export const SLACK_MAX_SKEW_SECONDS = 300;

/** `action_id` of the Acknowledge button (see `buildSlackPayload`). */
export const SLACK_ACK_ACTION_ID = "notification_acknowledge";

const JSON_HEADERS = { "Content-Type": "application/json" };

const blockActionsPayloadSchema = z.object({
  type: z.string(),
  user: z.object({
    id: z.string().min(1),
    username: z.string().optional(),
    name: z.string().optional(),
  }),
  response_url: z.string().optional(),
  actions: z
    .array(
      z.object({
        action_id: z.string(),
        value: z.string().optional(),
      }),
    )
    .default([]),
});

function respond({
  status,
  body = "",
}: {
  status: number;
  body?: string;
}): NotificationInteractionHandlerResult {
  return { kind: "respond", response: { status, body } };
}

type NotificationInteractionHandlerResult = Awaited<
  ReturnType<NotificationInteractionHandler["handle"]>
>;

/** Hex HMAC-SHA256 signature Slack expects: `v0=<hex>`. Exported for tests. */
export function computeSlackSignature({
  signingSecret,
  timestamp,
  rawBody,
}: {
  signingSecret: string;
  timestamp: string;
  rawBody: string;
}): string {
  return `v0=${createHmac("sha256", signingSecret)
    .update(`v0:${timestamp}:${rawBody}`)
    .digest("hex")}`;
}

function signaturesMatch({
  expected,
  received,
}: {
  expected: string;
  received: string;
}): boolean {
  const a = Buffer.from(expected);
  const b = Buffer.from(received);
  return a.length === b.length && timingSafeEqual(a, b);
}

function renderReply({
  outcome,
  responseUrl,
}: {
  outcome: NotificationInteractionOutcome;
  responseUrl: string | undefined;
}): NotificationInteractionHttpResponse {
  const text =
    outcome.status === "unlinked"
      ? `${outcome.message} ${outcome.linkUrl}`
      : outcome.message;
  const httpsUrl =
    responseUrl && responseUrl.startsWith("https://") ? responseUrl : undefined;
  return {
    status: 200,
    headers: JSON_HEADERS,
    body: "{}",
    ...(httpsUrl
      ? {
          followUp: {
            url: httpsUrl,
            body: {
              response_type: "ephemeral",
              replace_original: false,
              text,
            },
          },
        }
      : {}),
  };
}

/**
 * Slack interactivity handler. Verifies `X-Slack-Signature` against the signing
 * secret (HMAC-SHA256 over `v0:<timestamp>:<raw body>`, timing-safe compare,
 * 5 minute window) and turns an Acknowledge button click into an action.
 */
export const slackInteractionHandler: NotificationInteractionHandler<{
  signingSecret?: string;
}> = {
  isEnabled: ({ strategyConfig }) => Boolean(strategyConfig.signingSecret),

  async handle({ request, strategyConfig, now }) {
    const signingSecret = strategyConfig.signingSecret;
    if (!signingSecret) {
      return respond({ status: 401, body: "Slack interactions are not configured" });
    }
    const timestamp = request.headers.get("x-slack-request-timestamp") ?? "";
    const signature = request.headers.get("x-slack-signature") ?? "";
    const timestampSeconds = Number(timestamp);
    if (
      !timestamp ||
      !signature ||
      !Number.isFinite(timestampSeconds) ||
      Math.abs(now.getTime() / 1000 - timestampSeconds) > SLACK_MAX_SKEW_SECONDS
    ) {
      return respond({ status: 401, body: "Invalid or stale request" });
    }
    const expected = computeSlackSignature({
      signingSecret,
      timestamp,
      rawBody: request.rawBody,
    });
    if (!signaturesMatch({ expected, received: signature })) {
      return respond({ status: 401, body: "Invalid signature" });
    }

    const rawPayload = new URLSearchParams(request.rawBody).get("payload");
    if (!rawPayload) return respond({ status: 400, body: "Missing payload" });
    let json: unknown;
    try {
      json = JSON.parse(rawPayload);
    } catch {
      return respond({ status: 400, body: "Malformed payload" });
    }
    const parsed = blockActionsPayloadSchema.safeParse(json);
    if (!parsed.success) return respond({ status: 400, body: "Malformed payload" });
    const payload = parsed.data;

    if (payload.type !== "block_actions") return respond({ status: 200 });
    const action = payload.actions.find(
      (a) => a.action_id === SLACK_ACK_ACTION_ID,
    );
    if (!action) return respond({ status: 200 });
    if (!action.value) return respond({ status: 400, body: "Missing action" });

    return {
      kind: "acknowledge",
      actionId: action.value,
      actor: {
        externalUserId: payload.user.id,
        displayName: payload.user.username ?? payload.user.name,
      },
      replayKey: `slack:${timestamp}:${signature}`,
      reply: (outcome) =>
        renderReply({ outcome, responseUrl: payload.response_url }),
    };
  },
};
