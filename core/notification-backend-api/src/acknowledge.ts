import { pluginMetadata } from "@checkstack/notification-common";
import { createExtensionPoint, type RpcClient } from "@checkstack/backend-api";
import { type Logger, type Versioned } from "@checkstack/common";
import type { Text } from "@checkstack/common";

/**
 * What an "Acknowledge" button does, contributed by the plugin that owns the
 * domain concept (triage acknowledges a system's problems). notification-backend
 * only stores the handle, verifies the clicker, and calls `execute` with an
 * RPC client that acts AS the clicking user, so the plugin's own procedures
 * enforce the same authorization the UI does.
 */
export interface NotificationAcknowledgeAction<TParams = unknown> {
  /** Namespaced id: `<pluginId>.<name>`, e.g. `triage.acknowledge`. Verified against the contributing plugin. */
  id: string;
  /**
   * The `params` a notification attaches to the button. They are STORED with
   * the button's server-side handle until it is clicked, so the shape is
   * versioned: a handle minted before an upgrade is migrated by this schema's
   * migrations, never rejected.
   */
  params: Versioned<TParams>;
  /** Button text ("Acknowledge"). */
  label: Text;
  /**
   * Apply the action as the clicking user. Throw an `ORPCError` (FORBIDDEN,
   * NOT_FOUND, ...) to report a refusal; the platform maps it to a reply. Must
   * be idempotent: a double click or a retry is harmless.
   */
  execute(args: {
    params: TParams;
    /** The Checkstack user who clicked. */
    userId: string;
    /** Calls procedures as `userId`: full access-rule and team enforcement. */
    rpcClient: RpcClient;
    logger: Logger;
  }): Promise<NotificationAcknowledgeResult>;
  /**
   * Whether somebody still has to take care of this. Asked before a channel
   * reaches a person late (a phone call that had to wait, a retried message).
   * Absent: always.
   */
  isStillNeeded?(args: { params: TParams }): Promise<boolean>;
}

/** What an acknowledge action reports back to the person who clicked. */
export interface NotificationAcknowledgeResult {
  /** `done`: applied now. `already-done`: it was applied before. */
  status: "done" | "already-done";
  /** Shown to the person who clicked. */
  message: Text;
}

export interface NotificationAcknowledgeActionExtensionPoint {
  register<TParams>(action: NotificationAcknowledgeAction<TParams>): void;
}

/**
 * Register an acknowledge action a notification can offer as a button,
 * executed as the clicking user.
 */
export const notificationAcknowledgeActionExtensionPoint =
  createExtensionPoint<NotificationAcknowledgeActionExtensionPoint>({
    plugin: pluginMetadata,
    id: "acknowledgeAction",
    contributions: { register: { ids: "qualified" } },
    description: "Register an acknowledge action a notification can offer as a button, executed as the clicking user.",
    since: "1.0.0",
  });
