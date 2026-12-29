import { type ErasedNotificationSendContext, type NotificationContactResolution, type NotificationPayload, type RegisteredNotificationStrategy } from "@checkstack/notification-backend-api";
import type { Logger } from "@checkstack/common";
import type {
  LinkCodeChannelListing,
  LinkCodeChannelProvider,
  LinkCodeDeliveryResult,
} from "@checkstack/auth-backend-api";
import { extractErrorMessage, resolveText } from "@checkstack/common";
import { enabledStrategies } from "./channel-state";
import type { ChannelIdentity } from "./interaction-stores";
import { toUsableContact } from "./resolve-contact";
import { resolveStrategyUserConfig } from "./resolve-user-config";
import type { StrategyService, UserPreferenceConfig } from "./strategy-service";

/**
 * The notification side of auth's "Send me a code" (account linking): which
 * of a user's channels count as CONFIRMED, and delivery of the code to one.
 * Contributed through `linkCodeChannelExtensionPoint` (auth-backend-api), so the
 * auth platform never imports notification code.
 *
 * A channel is confirmed when the account proved it before, never because
 * someone typed an address:
 *
 * - email (`auth-email` strategies): only to the `verifiedEmail` auth passes
 *   (the stored address, verified, not a placeholder);
 * - an OAuth-linked channel (`oauth-link`): the user linked it by signing in to
 *   the chat platform;
 * - a per-user chat contact (`user-config`, e.g. a Telegram chat id or Webex
 *   person id) ONLY when it equals a chat identity the user linked with a code
 *   (`notification_channel_identities`);
 * - a personal channel address (`identity`, e.g. a Backstage user) ONLY when
 *   the person proved it by signing in or typing a code back
 *   (`notification_personal_identities`, see `isProvenByPerson`), never an
 *   admin-vouched, imported or guessed one.
 *
 * Kept in this one file so the seam stays small and isolated.
 */

/** A confirmed channel plus what delivery needs (never sent to the browser). */
export interface ConfirmedChannel
  extends Pick<LinkCodeChannelListing, "id" | "kind" | "requiresVerifiedEmail"> {
  label: string;
  strategyQualifiedId: string;
  contact: string;
}

/** A personal channel address the person proved (sign-in or a code). */
export interface ProvenPersonalContact {
  strategyQualifiedId: string;
  contact: string;
}

interface StrategyFacts {
  qualifiedId: string;
  displayName: string;
  contactResolution: NotificationContactResolution;
}

/**
 * PURE: the confirmed channels of one user. `enabledStrategyIds` holds the
 * strategies that are enabled AND configured by an administrator.
 */
export function confirmedLinkCodeChannels({
  strategies,
  enabledStrategyIds,
  preferences,
  identities,
  personalContacts = [],
  verifiedEmail,
}: {
  strategies: readonly StrategyFacts[];
  enabledStrategyIds: ReadonlySet<string>;
  preferences: ReadonlyMap<string, Pick<UserPreferenceConfig, "externalId" | "userConfig">>;
  identities: readonly Pick<ChannelIdentity, "strategyQualifiedId" | "externalUserId">[];
  /** Personal channel addresses the person proved themselves. */
  personalContacts?: readonly ProvenPersonalContact[];
  verifiedEmail: string | undefined;
}): ConfirmedChannel[] {
  const channels: ConfirmedChannel[] = [];
  for (const strategy of strategies) {
    if (!enabledStrategyIds.has(strategy.qualifiedId)) continue;
    const resolution = strategy.contactResolution;
    const pref = preferences.get(strategy.qualifiedId);
    switch (resolution.type) {
      case "auth-email": {
        const contact = toUsableContact(verifiedEmail);
        if (contact) {
          channels.push({
            id: `email:${strategy.qualifiedId}`,
            kind: "email",
            // The channel is only the verified address: auth drops it without
            // one and relabels it with the masked address.
            requiresVerifiedEmail: true,
            label: strategy.displayName,
            strategyQualifiedId: strategy.qualifiedId,
            contact,
          });
        }
        break;
      }
      case "oauth-link": {
        const contact = toUsableContact(pref?.externalId);
        if (contact) {
          channels.push({
            id: `chat:${strategy.qualifiedId}`,
            kind: "chat",
            label: strategy.displayName,
            strategyQualifiedId: strategy.qualifiedId,
            contact,
          });
        }
        break;
      }
      case "user-config": {
        const contact = toUsableContact(pref?.userConfig?.[resolution.field]);
        const proven =
          contact !== undefined &&
          identities.some(
            (identity) =>
              identity.strategyQualifiedId === strategy.qualifiedId &&
              identity.externalUserId === contact,
          );
        if (contact && proven) {
          channels.push({
            id: `chat:${strategy.qualifiedId}`,
            kind: "chat",
            label: strategy.displayName,
            strategyQualifiedId: strategy.qualifiedId,
            contact,
          });
        }
        break;
      }
      case "identity": {
        const contact = toUsableContact(
          personalContacts.find((p) => p.strategyQualifiedId === strategy.qualifiedId)
            ?.contact,
        );
        if (contact) {
          channels.push({
            id: `personal:${strategy.qualifiedId}`,
            kind: "chat",
            label: strategy.displayName,
            strategyQualifiedId: strategy.qualifiedId,
            contact,
          });
        }
        break;
      }
      case "custom": {
        // The channel resolves the contact itself: nothing here proves the
        // person controls it, so it is not a separately confirmed channel.
        break;
      }
      default: {
        const unknown: never = resolution;
        throw new Error(`Unknown contact resolution: ${JSON.stringify(unknown)}`);
      }
    }
  }
  return channels;
}

export function createLinkCodeChannelProvider({
  strategies,
  strategyService,
  listIdentities,
  listPersonalContacts,
  getUserName,
  logger,
}: {
  strategies: () => RegisteredNotificationStrategy[];
  strategyService: Pick<
    StrategyService,
    | "getStrategySettings"
    | "getStrategyConfig"
    | "getLayoutConfig"
    | "getUserPreference"
    | "getUserPreferences"
  >;
  listIdentities: (args: { userId: string }) => Promise<ChannelIdentity[]>;
  /** The identity service's `provenContactsOf`. */
  listPersonalContacts: (args: { userId: string }) => Promise<ProvenPersonalContact[]>;
  getUserName: (args: { userId: string }) => Promise<string | undefined>;
  logger: Logger;
}): LinkCodeChannelProvider {
  const list = async ({
    userId,
    verifiedEmail,
  }: {
    userId: string;
    verifiedEmail: string | undefined;
  }): Promise<ConfirmedChannel[]> => {
    const all = strategies();
    const usable = await enabledStrategies({ strategies: all, strategyService });
    const enabled = new Set(
      usable.map(({ strategy }) => strategy.qualifiedId),
    );
    const preferences = await strategyService.getUserPreferences({
      userId,
      strategyIds: [...enabled],
      onUnreadable: ({ strategyId }) => {
        // A contact nobody can read is not confirmed.
        enabled.delete(strategyId);
        logger.warn(
          `The settings of ${userId} for ${strategyId} cannot be read, so the channel gets no link codes`,
        );
      },
    });
    return confirmedLinkCodeChannels({
      strategies: all.map((s) => ({
        qualifiedId: s.qualifiedId,
        displayName: resolveText(s.label),
        contactResolution: s.contactResolution,
      })),
      enabledStrategyIds: enabled,
      preferences,
      identities: await listIdentities({ userId }),
      personalContacts: await listPersonalContacts({ userId }),
      verifiedEmail,
    });
  };

  return {
    id: "notification",

    async listChannels({ userId, verifiedEmail }) {
      const channels = await list({ userId, verifiedEmail });
      return channels.map(({ id, kind, label, requiresVerifiedEmail }) => ({
        id,
        kind,
        label,
        ...(requiresVerifiedEmail === undefined ? {} : { requiresVerifiedEmail }),
      }));
    },

    async deliver({ userId, verifiedEmail, channelId, message }): Promise<LinkCodeDeliveryResult> {
      const channels = await list({ userId, verifiedEmail });
      const channel = channels.find((c) => c.id === channelId);
      if (!channel) return { ok: false, code: "unknown-channel" };
      const strategy = strategies().find(
        (s) => s.qualifiedId === channel.strategyQualifiedId,
      );
      if (!strategy) return { ok: false, code: "unknown-channel" };
      const strategyConfig = await strategyService.getStrategyConfig({ strategy });
      if (!strategyConfig) {
        return { ok: false, code: "not-configured", message: "Channel is not configured" };
      }
      const pref = await strategyService.getUserPreference(userId, strategy.qualifiedId);
      const payload: NotificationPayload = {
        title: resolveText(message.title),
        body: resolveText(message.body),
        importance: "warning",
        action: {
          label: resolveText(message.action.label),
          url: message.action.url,
        },
        timestamp: new Date().toISOString(),
        type: "transactional",
        source: "Sign-in",
      };
      const sendContext: ErasedNotificationSendContext = {
        user: {
          userId,
          // Only the verified address is ever handed to a strategy.
          email: verifiedEmail,
          displayName: await getUserName({ userId }),
        },
        contact: channel.contact,
        notification: payload,
        strategyConfig,
        userConfig: await resolveStrategyUserConfig({
          userConfigSchema: strategy.userConfig,
          storedUserConfig: pref?.userConfig,
        }),
        layoutConfig: await strategyService.getLayoutConfig({ strategy }),
        logger,
      };
      try {
        const result = await strategy.send(sendContext);
        return result.ok
          ? { ok: true }
          : {
              ok: false,
              code: "delivery-failed",
              message: result.error ?? "Delivery failed",
            };
      } catch (error) {
        // Never log the message: it carries the code.
        logger.warn(
          `Link code delivery via ${strategy.qualifiedId} failed: ${extractErrorMessage(error)}`,
        );
        return {
          ok: false,
          code: "delivery-failed",
          message: extractErrorMessage(error, "Delivery failed"),
        };
      }
    },
  };
}
