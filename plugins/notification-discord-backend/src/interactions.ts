import { type NotificationInteractionHandler, type NotificationInteractionHttpResponse, type NotificationInteractionOutcome, type NotificationInteractionParseResult } from "@checkstack/notification-backend-api";
import { createPublicKey, verify } from "node:crypto";
import { z } from "zod";

/** Discord signs with a timestamp; anything older is treated as a replay. */
export const DISCORD_MAX_SKEW_SECONDS = 300;

/** `custom_id` prefix of the Acknowledge button: `ack:<actionId>`. */
export const DISCORD_ACK_PREFIX = "ack:";

/** DER prefix of an Ed25519 SubjectPublicKeyInfo; the 32 raw key bytes follow. */
const ED25519_SPKI_PREFIX = Buffer.from("302a300506032b6570032100", "hex");

const JSON_HEADERS = { "Content-Type": "application/json" };

const discordUserSchema = z.object({
  id: z.string().min(1),
  username: z.string().optional(),
  global_name: z.string().nullish(),
});

const interactionSchema = z.object({
  id: z.string().min(1),
  type: z.number(),
  data: z.object({ custom_id: z.string().optional() }).optional(),
  member: z.object({ user: discordUserSchema }).optional(),
  user: discordUserSchema.optional(),
});

function respond({
  status,
  body = "",
  json = false,
}: {
  status: number;
  body?: string;
  json?: boolean;
}): NotificationInteractionParseResult {
  return {
    kind: "respond",
    response: { status, body, ...(json ? { headers: JSON_HEADERS } : {}) },
  };
}

/** Verify Discord's Ed25519 signature over `timestamp + rawBody`. Never throws. */
export function verifyDiscordSignature({
  publicKeyHex,
  signatureHex,
  timestamp,
  rawBody,
}: {
  publicKeyHex: string;
  signatureHex: string;
  timestamp: string;
  rawBody: string;
}): boolean {
  if (!/^[0-9a-fA-F]{64}$/.test(publicKeyHex)) return false;
  if (!/^[0-9a-fA-F]{128}$/.test(signatureHex)) return false;
  try {
    const key = createPublicKey({
      key: Buffer.concat([ED25519_SPKI_PREFIX, Buffer.from(publicKeyHex, "hex")]),
      format: "der",
      type: "spki",
    });
    return verify(
      null,
      Buffer.from(timestamp + rawBody),
      key,
      Buffer.from(signatureHex, "hex"),
    );
  } catch {
    return false;
  }
}

function renderReply({
  outcome,
}: {
  outcome: NotificationInteractionOutcome;
}): NotificationInteractionHttpResponse {
  const content =
    outcome.status === "unlinked"
      ? `${outcome.message} ${outcome.linkUrl}`
      : outcome.message;
  return {
    status: 200,
    headers: JSON_HEADERS,
    // type 4: channel message with source; flags 64: only the clicker sees it.
    body: JSON.stringify({
      type: 4,
      data: { content, flags: 64, allowed_mentions: { parse: [] } },
    }),
  };
}

/**
 * Discord interactions endpoint handler. Verifies the Ed25519 signature with the
 * application's public key, answers the PING handshake and turns an Acknowledge
 * button click into an action.
 */
export const discordInteractionHandler: NotificationInteractionHandler<{
  publicKey?: string;
}> = {
  isEnabled: ({ strategyConfig }) => Boolean(strategyConfig.publicKey),

  async handle({ request, strategyConfig, now }) {
    const publicKey = strategyConfig.publicKey;
    if (!publicKey) {
      return respond({ status: 401, body: "Discord interactions are not configured" });
    }
    const signature = request.headers.get("x-signature-ed25519") ?? "";
    const timestamp = request.headers.get("x-signature-timestamp") ?? "";
    const timestampSeconds = Number(timestamp);
    if (
      !signature ||
      !timestamp ||
      !verifyDiscordSignature({
        publicKeyHex: publicKey,
        signatureHex: signature,
        timestamp,
        rawBody: request.rawBody,
      })
    ) {
      return respond({ status: 401, body: "Invalid request signature" });
    }
    if (
      !Number.isFinite(timestampSeconds) ||
      Math.abs(now.getTime() / 1000 - timestampSeconds) > DISCORD_MAX_SKEW_SECONDS
    ) {
      return respond({ status: 401, body: "Stale request" });
    }

    let json: unknown;
    try {
      json = JSON.parse(request.rawBody);
    } catch {
      return respond({ status: 400, body: "Malformed body" });
    }
    const parsed = interactionSchema.safeParse(json);
    if (!parsed.success) return respond({ status: 400, body: "Malformed body" });
    const interaction = parsed.data;

    // 1 = PING (endpoint verification handshake).
    if (interaction.type === 1) {
      return respond({ status: 200, body: JSON.stringify({ type: 1 }), json: true });
    }
    const customId = interaction.data?.custom_id;
    // 3 = MESSAGE_COMPONENT. Anything else: acknowledge silently (6 = deferred update).
    if (
      interaction.type !== 3 ||
      !customId ||
      !customId.startsWith(DISCORD_ACK_PREFIX)
    ) {
      return respond({ status: 200, body: JSON.stringify({ type: 6 }), json: true });
    }
    const actionId = customId.slice(DISCORD_ACK_PREFIX.length);
    const user = interaction.member?.user ?? interaction.user;
    if (!actionId || !user) return respond({ status: 400, body: "Missing action" });

    return {
      kind: "acknowledge",
      actionId,
      actor: {
        externalUserId: user.id,
        displayName: user.global_name ?? user.username,
      },
      replayKey: `discord:${interaction.id}`,
      reply: (outcome) => renderReply({ outcome }),
    };
  },
};
