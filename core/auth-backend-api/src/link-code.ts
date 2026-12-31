import type { Text } from "@checkstack/common";

/**
 * Where a link code can go: the channels the EXISTING account confirmed before
 * the link request (a verified email address, a linked chat account).
 *
 * Auth is a platform package and knows no delivery channel, so the delivery
 * side (notification-backend) contributes a provider through
 * `linkCodeChannelExtensionPoint`. Auth decides WHICH address is trustworthy
 * (it passes the stored email only when it is verified and not a placeholder,
 * and drops any channel that declares `requiresVerifiedEmail` otherwise); the
 * provider only lists and delivers to what the account already had. Nothing
 * supplied by the new sign-in ever reaches a provider.
 */
export interface LinkCodeMessage {
  title: Text;
  /** Markdown body. Contains the code: deliver it, never log or store it. */
  body: Text;
  action: { label: Text; url: string };
}

/** One confirmed channel a provider offers for a user. */
export interface LinkCodeChannelListing {
  /** Stable between `listChannels` and `deliver`. */
  id: string;
  /**
   * What the channel is (`"email"`, `"chat"`, `"push"`, ...). Open: the browser
   * shows the label and may pick an icon by kind; the platform never branches
   * on it.
   */
  kind: string;
  label: Text;
  /**
   * The trust policy of the channel: `true` when it is only trustworthy because
   * it is the account's VERIFIED email address (the platform then drops it when
   * there is none, shows the masked address instead of `label`, and is the only
   * kind it offers an account still on an administrator-set password). `false`
   * or absent for a channel the account proved some other way (a linked chat
   * account).
   */
  requiresVerifiedEmail?: boolean;
}

/** Why a delivery did not happen. */
export type LinkCodeFailureCode =
  /** The channel is not offered to this user right now. */
  | "unknown-channel"
  /** The delivery channel exists but is not set up. */
  | "not-configured"
  /** The provider tried and failed. */
  | "delivery-failed";

export type LinkCodeDeliveryResult =
  { ok: true } | { ok: false; code: LinkCodeFailureCode; message?: string };

export interface LinkCodeChannelProvider {
  /**
   * Stable id of this provider (`"notification"`). The platform qualifies it
   * with the contributing plugin (`<pluginId>.<id>`) so a duplicate throws
   * naming both plugins.
   */
  id: string;
  /**
   * The confirmed channels of `userId` a code can be delivered to right now.
   * `verifiedEmail` is the stored address when it is verified (never a
   * placeholder), `undefined` otherwise: an email channel needs it.
   */
  listChannels(args: {
    userId: string;
    verifiedEmail: string | undefined;
  }): Promise<LinkCodeChannelListing[]>;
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
