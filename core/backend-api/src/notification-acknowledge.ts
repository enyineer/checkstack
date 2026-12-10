import type { z } from "zod";
import { createExtensionPoint } from "./extension-point";
import type { Logger, RpcClient } from "./types";

/**
 * What an "Acknowledge" button does, contributed by the plugin that owns the
 * domain concept (triage acknowledges a system's problems). notification-backend
 * only stores the handle, verifies the clicker, and calls `execute` with an
 * RPC client that acts AS the clicking user, so the plugin's own procedures
 * enforce the same authorization the UI does.
 */
export interface NotificationAcknowledgeAction<TParams = unknown> {
  /** Namespaced id: `<pluginId>.<name>`, e.g. `triage.acknowledge`. */
  id: string;
  /** Validates the `params` a notification attached to the button. */
  paramsSchema: z.ZodType<TParams>;
  /** Button text; defaults to "Acknowledge". */
  label?: string;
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
  }): Promise<{ status: "done" | "already-done"; message: string }>;
}

export interface NotificationAcknowledgeActionExtensionPoint {
  register<TParams>(
    action: NotificationAcknowledgeAction<TParams>,
  ): void;
}

/**
 * Register an acknowledge action a notification can offer as a button,
 * executed as the clicking user.
 */
export const notificationAcknowledgeActionExtensionPoint =
  createExtensionPoint<NotificationAcknowledgeActionExtensionPoint>(
    "notification.acknowledgeAction",
  );

