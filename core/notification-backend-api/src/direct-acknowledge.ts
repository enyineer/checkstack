import { pluginMetadata } from "@checkstack/notification-common";
import { createServiceRef } from "@checkstack/backend-api";
import type { NotificationInteractionOutcome } from "./strategy";

/**
 * Resolve an acknowledge button handle for a channel that already knows WHO is
 * answering, without a chat account link: a phone call placed to the
 * recipient, where the person pressing the key is the person we dialed.
 *
 * It does exactly what a chat button click does after the clicker is
 * identified: the stored action runs through an RPC client acting AS the
 * handle's recipient, so the owning plugin's procedure enforces the same access
 * rules as the UI. The handle must belong to the strategy and the user it was
 * minted for, must not be expired, and `replayKey` makes a repeated delivery of
 * the same key press a no-op.
 */
export interface DirectAcknowledgeService {
  acknowledge(args: {
    /** `notification.interactive.acknowledge.actionId` of the sent message. */
    actionId: string;
    /** The channel that carried the handle (`<pluginId>.<strategyId>`). */
    strategyQualifiedId: string;
    /** The person the handle was minted for and who answered. */
    userId: string;
    /** Unique per answer (e.g. `voice:<callId>:<stepId>`). */
    replayKey: string;
  }): Promise<NotificationInteractionOutcome>;
  /**
   * Whether the matter behind the handle still needs somebody. True unless its
   * owner says otherwise, also when that cannot be told: better one message too
   * many. Never throws.
   */
  isStillNeeded(args: {
    actionId: string;
    strategyQualifiedId: string;
    userId: string;
  }): Promise<boolean>;
}

export const directAcknowledgeServiceRef =
  createServiceRef<DirectAcknowledgeService>({ plugin: pluginMetadata, id: "directAcknowledge" });
