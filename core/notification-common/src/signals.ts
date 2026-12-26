import { createSignal } from "@checkstack/signal-common";
import { z } from "zod";
import { ImportanceSchema } from "./schemas";
import { pluginMetadata } from "./plugin-metadata";

/**
 * Signal emitted when a new notification is received.
 * Used to update the notification bell count and show realtime notifications.
 */
export const NOTIFICATION_RECEIVED = createSignal({
  plugin: pluginMetadata,
  id: "received",
  scope: "plugin",
  payloadSchema: z.object({
    id: z.string(),
    title: z.string(),
    body: z.string(),
    importance: ImportanceSchema,
  }),
});

/**
 * Signal emitted when a notification is marked as read.
 */
export const NOTIFICATION_READ = createSignal({
  plugin: pluginMetadata,
  id: "read",
  scope: "plugin",
  payloadSchema: z.object({
    notificationId: z.string().optional(), // undefined means all marked as read
  }),
});
