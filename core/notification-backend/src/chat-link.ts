import { unknownName } from "@checkstack/common";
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
 * clicker sees. `recipient` is the Checkstack user the code is bound to: the
 * user the button was sent to, or (`claimed`) the user who claimed this chat
 * account from a team channel click's link (see `startClickerChatLink`).
 */
export async function startChatLink({
  verification,
  recipient,
  channelName,
  actor,
  strategyId,
  buildLinkUrl,
  claimed = false,
}: {
  verification: VerificationService;
  recipient: { userId: string; name: string; email?: string };
  channelName: string;
  actor: { externalUserId: string; displayName?: string };
  strategyId: string;
  buildLinkUrl: (args: { challengeId: string }) => string;
  claimed?: boolean;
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
      name: `${actor.displayName ?? unknownName({ thing: "account" })} on ${channelName}`,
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
  if (claimed) {
    return {
      ok: true,
      challengeId: issued.challengeId,
      message: `${who} asked to link this ${channelName} account to their Checkstack account. Your clicks would then act as ${recipient.name}, with their permissions. Only if you are ${recipient.name}: open ${linkUrl} signed in as them and enter code ${formatVerificationCode({ code: issued.code })} (it works for ${describeMinutes({ ms: CHAT_LINK_TTL_MS })}). If you are not ${recipient.name}, ignore this and nothing is linked.`,
    };
  }
  return {
    ok: true,
    challengeId: issued.challengeId,
    message: `This alert was sent to ${who} in Checkstack. To let your ${channelName} clicks act as them, open ${linkUrl} signed in as ${recipient.name} and enter code ${formatVerificationCode({ code: issued.code })}. The code works for ${describeMinutes({ ms: CHAT_LINK_TTL_MS })}; then click the button again. If you are not ${recipient.name}, ignore this.`,
  };
}

/**
 * First step of linking from an unlinked click on a TEAM channel button.
 * Nobody in particular was sent the button, so there is no Checkstack user to
 * bind a code to yet. The reply carries only a link (a challenge bound to the
 * clicking chat account, {@link clickerPrincipalId}, so rate limits count per
 * clicker, never per channel) and NO code: the person who opens it signed in
 * claims the chat account (`claimChatLink`). The chat account's next click
 * then gets a code bound to that claiming user, in a reply that names them
 * (`startChatLink` with `claimed`). Confirmed on both sides: a code can only
 * be redeemed by the account that claimed it, and the chat account sees whom
 * it is about to act as before it ever gets a code, so a code typed into the
 * wrong session cannot link someone else.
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
  const who = actor.displayName ?? unknownName({ thing: "account" });
  const issued = await verification.issue({
    userId: clickerPrincipalId({ strategyId, externalUserId: actor.externalUserId }),
    purpose: CHAT_LINK_PURPOSE,
    subject: chatLinkSubject({ strategyId, externalUserId: actor.externalUserId }),
    requester: { name: `${who} on ${channelName}` },
    action: `claim this ${channelName} account for your Checkstack account`,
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
    message: `To act from ${channelName}, link your account once: open ${linkUrl} signed in to Checkstack and confirm it is your account, then click the button again to get your code. The link works for ${describeMinutes({ ms: CHAT_LINK_TTL_MS })}. Only you can see it: never share it.`,
  };
}
