import { createHash } from "node:crypto";
import { z } from "zod";
import {
  formatVerificationCode,
  type VerificationService,
} from "@checkstack/backend-api";

/**
 * Linking a chat account (the identity behind Acknowledge buttons) to a
 * Checkstack user, on top of `coreServices.verification`.
 *
 * An unlinked click on a button proves (through the platform's signature) who
 * the CHAT account is. The button was minted for one Checkstack user, the
 * notification's recipient, so the code is bound to that user: only they,
 * signed in, can confirm it, and only with the code the click reply showed the
 * chat account. Nobody else can claim the chat identity, and a click on
 * someone else's button cannot link to the clicker's own account.
 */
export const CHAT_LINK_PURPOSE = "notification.chat-link";

/** How long the code in an unlinked-click reply works. */
export const CHAT_LINK_TTL_MS = 15 * 60_000;

/** What the confirm screen and the link need, stored with the challenge. */
export const ChatLinkContextSchema = z.object({
  strategyId: z.string().min(1),
  externalUserId: z.string().min(1),
  displayName: z.string().optional(),
});
export type ChatLinkContext = z.infer<typeof ChatLinkContextSchema>;

export function chatLinkSubject({
  strategyId,
  externalUserId,
}: {
  strategyId: string;
  externalUserId: string;
}): string {
  return `${strategyId}:${externalUserId}`;
}

/** Parse a challenge's stored context; `undefined` when it is not a chat link. */
export function parseChatLinkContext(
  context: Record<string, string>,
): ChatLinkContext | undefined {
  const parsed = ChatLinkContextSchema.safeParse(context);
  return parsed.success ? parsed.data : undefined;
}

function describeMinutes({ ms }: { ms: number }): string {
  const minutes = Math.round(ms / 60_000);
  return minutes === 1 ? "1 minute" : `${minutes} minutes`;
}

/**
 * The verification "user" of a team channel click's link code: the clicking
 * chat account itself. A team channel button has no single Checkstack
 * recipient, so the code is bound to (and budgeted per) the CLICKER: every
 * chat account gets its own issue limit, and one busy channel never exhausts
 * the link codes of everyone else in it. Never a real user id (user ids carry
 * no `:`).
 */
export function clickerPrincipalId({
  strategyId,
  externalUserId,
}: {
  strategyId: string;
  externalUserId: string;
}): string {
  return clickerPrincipalFromParam(clickerParam({ strategyId, externalUserId }));
}

/** The `clicker` value a team link URL carries (`<strategyId>:<externalUserId>`). */
export function clickerParam({
  strategyId,
  externalUserId,
}: {
  strategyId: string;
  externalUserId: string;
}): string {
  return chatLinkSubject({ strategyId, externalUserId });
}

/**
 * The verification user id behind a link URL's `clicker` value: a hash, so a
 * long platform user id never exceeds the verification user id limit.
 */
export function clickerPrincipalFromParam(clicker: string): string {
  return `chat-clicker:${createHash("sha256").update(clicker).digest("hex").slice(0, 48)}`;
}

export type StartChatLinkResult =
  | { ok: true; challengeId: string; message: string }
  | { ok: false; message: string };

/**
 * Issue the link code for an unlinked click and word the private reply the
 * clicker sees. `recipient` is the Checkstack user the button was sent to.
 */
export async function startChatLink({
  verification,
  recipient,
  channelName,
  actor,
  strategyId,
  buildLinkUrl,
}: {
  verification: VerificationService;
  recipient: { userId: string; name: string; email?: string };
  channelName: string;
  actor: { externalUserId: string; displayName?: string };
  strategyId: string;
  buildLinkUrl: (args: { challengeId: string }) => string;
}): Promise<StartChatLinkResult> {
  const context: ChatLinkContext = {
    strategyId,
    externalUserId: actor.externalUserId,
    ...(actor.displayName ? { displayName: actor.displayName } : {}),
  };
  const issued = await verification.issue({
    userId: recipient.userId,
    purpose: CHAT_LINK_PURPOSE,
    subject: chatLinkSubject({ strategyId, externalUserId: actor.externalUserId }),
    requester: {
      name: `${actor.displayName ?? actor.externalUserId} on ${channelName}`,
    },
    action: `link this ${channelName} account to ${recipient.name}'s Checkstack account`,
    context,
    ttlMs: CHAT_LINK_TTL_MS,
  });
  if (!issued.ok) {
    const minutes = Math.max(1, Math.ceil(issued.retryAfterMs / 60_000));
    return {
      ok: false,
      message: `Too many link codes were requested for this account. Try again in ${minutes === 1 ? "1 minute" : `${minutes} minutes`}.`,
    };
  }
  const who = recipient.email && recipient.email !== recipient.name
    ? `${recipient.name} (${recipient.email})`
    : recipient.name;
  const linkUrl = buildLinkUrl({ challengeId: issued.challengeId });
  return {
    ok: true,
    challengeId: issued.challengeId,
    message: `This alert was sent to ${who} in Checkstack. To let your ${channelName} clicks act as them, open ${linkUrl} signed in as ${recipient.name} and enter code ${formatVerificationCode({ code: issued.code })}. The code works for ${describeMinutes({ ms: CHAT_LINK_TTL_MS })}; then click the button again. If you are not ${recipient.name}, ignore this.`,
  };
}

/**
 * Issue the link code for an unlinked click on a TEAM channel button. Nobody
 * in particular was sent the button, so the code is bound to the clicking chat
 * account ({@link clickerPrincipalId}): whoever opens the link signed in to
 * Checkstack and types the code (shown only to the clicker) links that chat
 * account to themselves. Rate limits count per clicker, never per channel.
 */
export async function startClickerChatLink({
  verification,
  channelName,
  actor,
  strategyId,
  buildLinkUrl,
}: {
  verification: VerificationService;
  channelName: string;
  actor: { externalUserId: string; displayName?: string };
  strategyId: string;
  buildLinkUrl: (args: { challengeId: string; clicker: string }) => string;
}): Promise<StartChatLinkResult> {
  const context: ChatLinkContext = {
    strategyId,
    externalUserId: actor.externalUserId,
    ...(actor.displayName ? { displayName: actor.displayName } : {}),
  };
  const who = actor.displayName ?? actor.externalUserId;
  const issued = await verification.issue({
    userId: clickerPrincipalId({ strategyId, externalUserId: actor.externalUserId }),
    purpose: CHAT_LINK_PURPOSE,
    subject: chatLinkSubject({ strategyId, externalUserId: actor.externalUserId }),
    requester: { name: `${who} on ${channelName}` },
    action: `link this ${channelName} account to your Checkstack account`,
    context,
    ttlMs: CHAT_LINK_TTL_MS,
  });
  if (!issued.ok) {
    const minutes = Math.max(1, Math.ceil(issued.retryAfterMs / 60_000));
    return {
      ok: false,
      message: `Too many link codes were requested for your ${channelName} account. Try again in ${minutes === 1 ? "1 minute" : `${minutes} minutes`}.`,
    };
  }
  const linkUrl = buildLinkUrl({
    challengeId: issued.challengeId,
    clicker: clickerParam({ strategyId, externalUserId: actor.externalUserId }),
  });
  return {
    ok: true,
    challengeId: issued.challengeId,
    message: `To act from ${channelName}, link your account once: open ${linkUrl} signed in to Checkstack and enter code ${formatVerificationCode({ code: issued.code })}. The code works for ${describeMinutes({ ms: CHAT_LINK_TTL_MS })}; then click the button again. Only you can see this code: never share it.`,
  };
}
