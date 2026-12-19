import { createOwnedRegistry } from "@checkstack/backend-api";
import type {
  LinkCodeChannelListing,
  LinkCodeChannelProvider,
  LinkCodeDeliveryResult,
  LinkCodeMessage,
} from "@checkstack/auth-backend-api";
import type { LinkCodeChannel } from "@checkstack/auth-common";
import { resolveText } from "@checkstack/common";

/**
 * Where a link code can go (the contract lives in
 * `@checkstack/auth-backend-api`; this is the registry behind its extension
 * point). Auth decides which channels are trustworthy: a channel that declares
 * `requiresVerifiedEmail` survives only when the account has a verified,
 * non-placeholder address, and its label is rebuilt from that address, masked.
 */

/** A channel as offered: what the browser sees plus the trust flag auth keeps. */
export interface OfferedLinkCodeChannel extends LinkCodeChannel {
  /** The channel is only trustworthy because it is the verified email address. */
  requiresVerifiedEmail: boolean;
}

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
 * The channels to offer. A channel that `requiresVerifiedEmail` survives only
 * when the account has a verified, non-placeholder address (defence in depth: a
 * provider must not invent one), and its label is rebuilt from that address,
 * masked. Duplicate ids keep the first.
 */
export function offerableChannels({
  channels,
  verifiedEmail,
}: {
  channels: readonly LinkCodeChannelListing[];
  verifiedEmail: string | undefined;
}): OfferedLinkCodeChannel[] {
  const seen = new Set<string>();
  const result: OfferedLinkCodeChannel[] = [];
  for (const channel of channels) {
    if (seen.has(channel.id)) continue;
    const requiresVerifiedEmail = channel.requiresVerifiedEmail === true;
    if (requiresVerifiedEmail && !verifiedEmail) continue;
    seen.add(channel.id);
    result.push({
      id: channel.id,
      kind: channel.kind,
      requiresVerifiedEmail,
      label:
        requiresVerifiedEmail && verifiedEmail
          ? `Email to ${maskEmail({ email: verifiedEmail })}`
          : resolveText(channel.label),
    });
  }
  return result;
}

/** Why a delivery through the registry did not happen. */
export type LinkCodeRegistryDelivery = LinkCodeDeliveryResult;

/** Aggregates the registered providers. */
export interface LinkCodeChannelRegistry {
  register(args: {
    provider: LinkCodeChannelProvider;
    /** The contributing plugin. */
    owner: { pluginId: string };
  }): void;
  /** Every provider's channels, filtered through {@link offerableChannels}. */
  listChannels(args: {
    userId: string;
    verifiedEmail: string | undefined;
  }): Promise<OfferedLinkCodeChannel[]>;
  /**
   * Deliver to a channel that is offerable RIGHT NOW (re-listed, so a stale
   * or forged id is refused as `unknown-channel`).
   */
  deliver(args: {
    userId: string;
    verifiedEmail: string | undefined;
    channelId: string;
    message: LinkCodeMessage;
  }): Promise<LinkCodeRegistryDelivery>;
}

export function createLinkCodeChannelRegistry({
  onProviderError,
}: {
  /** A failing provider lists no channels; report it. */
  onProviderError?: (error: unknown) => void;
} = {}): LinkCodeChannelRegistry {
  // Owned registry keyed by `<pluginId>.<provider.id>`: a duplicate throws
  // naming both plugins and an uninstalled plugin's provider leaves (and stops
  // being offered channels).
  const providers = createOwnedRegistry<LinkCodeChannelProvider>({
    name: "auth.linkCodeChannel",
    idMode: "prefix",
  });

  const listPerProvider = async ({
    userId,
    verifiedEmail,
  }: {
    userId: string;
    verifiedEmail: string | undefined;
  }) =>
    Promise.all(
      providers.list().map(async (provider) => {
        try {
          const raw = await provider.listChannels({ userId, verifiedEmail });
          return { provider, channels: offerableChannels({ channels: raw, verifiedEmail }) };
        } catch (error) {
          onProviderError?.(error);
          return { provider, channels: [] as OfferedLinkCodeChannel[] };
        }
      }),
    );

  return {
    register({ provider, owner }) {
      providers.register({ owner, definition: provider });
    },
    async listChannels({ userId, verifiedEmail }) {
      const lists = await listPerProvider({ userId, verifiedEmail });
      const seen = new Set<string>();
      return lists
        .flatMap((l) => l.channels)
        .filter((channel) => {
          if (seen.has(channel.id)) return false;
          seen.add(channel.id);
          return true;
        });
    },
    async deliver({ userId, verifiedEmail, channelId, message }) {
      const lists = await listPerProvider({ userId, verifiedEmail });
      const owner = lists.find((l) => l.channels.some((c) => c.id === channelId));
      if (!owner) return { ok: false, code: "unknown-channel" };
      return owner.provider.deliver({ userId, verifiedEmail, channelId, message });
    },
  };
}
