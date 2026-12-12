import { createExtensionPoint } from "@checkstack/backend-api";
import type { LinkCodeChannel } from "@checkstack/auth-common";

/**
 * Where a link code can go: the channels the EXISTING account confirmed before
 * the link request (a verified email address, a linked chat account).
 *
 * Auth is a platform package and knows no delivery channel, so the delivery
 * side (notification-backend) contributes a provider through this extension
 * point. Auth decides WHICH address is trustworthy (it passes the stored email
 * only when it is verified and not a placeholder, and drops any email channel
 * otherwise); the provider only lists and delivers to what the account already
 * had. Nothing supplied by the new sign-in ever reaches a provider.
 */
export interface LinkCodeMessage {
  title: string;
  /** Markdown body. Contains the code: deliver it, never log or store it. */
  body: string;
  action: { label: string; url: string };
}

export type LinkCodeDeliveryResult = { ok: true } | { ok: false; error: string };

export interface LinkCodeChannelProvider {
  /**
   * The confirmed channels of `userId` a code can be delivered to right now.
   * `verifiedEmail` is the stored address when it is verified (never a
   * placeholder), `undefined` otherwise: an email channel needs it.
   * Ids must be stable between `listChannels` and `deliver`.
   */
  listChannels(args: {
    userId: string;
    verifiedEmail: string | undefined;
  }): Promise<LinkCodeChannel[]>;
  /** Deliver to one channel this provider listed for the user. */
  deliver(args: {
    userId: string;
    verifiedEmail: string | undefined;
    channelId: string;
    message: LinkCodeMessage;
  }): Promise<LinkCodeDeliveryResult>;
}

export interface LinkCodeChannelExtensionPoint {
  register(provider: LinkCodeChannelProvider): void;
}

/**
 * Contribute the "deliver a link code to a user's confirmed channel"
 * implementation (notification-backend does).
 */
export const linkCodeChannelExtensionPoint =
  createExtensionPoint<LinkCodeChannelExtensionPoint>("auth.linkCodeChannel");

/**
 * Masks an address for a browser that may belong to an attacker:
 * `jane.doe@acme.com` -> `j•••@acme.com`.
 */
export function maskEmail({ email }: { email: string }): string {
  const trimmed = email.trim();
  const at = trimmed.lastIndexOf("@");
  if (at <= 0) return "•••";
  return `${trimmed.slice(0, 1)}•••${trimmed.slice(at)}`;
}

/**
 * The channels to offer. An email channel survives only when the account has
 * a verified, non-placeholder address (defence in depth: a provider must not
 * invent one), and its label is rebuilt from that address, masked. Duplicate
 * ids keep the first.
 */
export function offerableChannels({
  channels,
  verifiedEmail,
}: {
  channels: readonly LinkCodeChannel[];
  verifiedEmail: string | undefined;
}): LinkCodeChannel[] {
  const seen = new Set<string>();
  const result: LinkCodeChannel[] = [];
  for (const channel of channels) {
    if (seen.has(channel.id)) continue;
    if (channel.kind === "email") {
      if (!verifiedEmail) continue;
      seen.add(channel.id);
      result.push({
        ...channel,
        label: `Email to ${maskEmail({ email: verifiedEmail })}`,
      });
      continue;
    }
    seen.add(channel.id);
    result.push(channel);
  }
  return result;
}

/** Aggregates the registered providers. */
export interface LinkCodeChannelRegistry {
  register(provider: LinkCodeChannelProvider): void;
  /** Every provider's channels, filtered through {@link offerableChannels}. */
  listChannels(args: {
    userId: string;
    verifiedEmail: string | undefined;
  }): Promise<LinkCodeChannel[]>;
  /**
   * Deliver to a channel that is offerable RIGHT NOW (re-listed, so a stale
   * or forged id is refused as `unknown-channel`).
   */
  deliver(args: {
    userId: string;
    verifiedEmail: string | undefined;
    channelId: string;
    message: LinkCodeMessage;
  }): Promise<LinkCodeDeliveryResult | { ok: false; error: "unknown-channel" }>;
}

export function createLinkCodeChannelRegistry({
  onProviderError,
}: {
  /** A failing provider lists no channels; report it. */
  onProviderError?: (error: unknown) => void;
} = {}): LinkCodeChannelRegistry {
  const providers: LinkCodeChannelProvider[] = [];

  const listPerProvider = async ({
    userId,
    verifiedEmail,
  }: {
    userId: string;
    verifiedEmail: string | undefined;
  }) =>
    Promise.all(
      providers.map(async (provider) => {
        try {
          const raw = await provider.listChannels({ userId, verifiedEmail });
          return { provider, channels: offerableChannels({ channels: raw, verifiedEmail }) };
        } catch (error) {
          onProviderError?.(error);
          return { provider, channels: [] as LinkCodeChannel[] };
        }
      }),
    );

  return {
    register(provider) {
      providers.push(provider);
    },
    async listChannels({ userId, verifiedEmail }) {
      const lists = await listPerProvider({ userId, verifiedEmail });
      return offerableChannels({
        channels: lists.flatMap((l) => l.channels),
        verifiedEmail,
      });
    },
    async deliver({ userId, verifiedEmail, channelId, message }) {
      const lists = await listPerProvider({ userId, verifiedEmail });
      const owner = lists.find((l) => l.channels.some((c) => c.id === channelId));
      if (!owner) return { ok: false, error: "unknown-channel" };
      return owner.provider.deliver({ userId, verifiedEmail, channelId, message });
    },
  };
}
