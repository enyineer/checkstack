import { defineHook } from "@checkstack/common";
import {
  DerivedStateSchema,
  pluginMetadata,
} from "@checkstack/dependency-common";
import { z } from "zod";

const ImpactNotificationSchema = z.object({
  /** Stays the same across redeliveries: the idempotency key of the send. */
  id: z.string(),
  /** The system whose health change moved the impact. */
  changedSystemId: z.string(),
  /** The downstream system whose followers are told. */
  systemId: z.string(),
  systemName: z.string().nullable(),
  /** The new impact; `null` = resolved. */
  derivedState: DerivedStateSchema.nullable(),
  /** The dependencies behind the impact. */
  upstreams: z.array(z.object({ systemId: z.string(), systemName: z.string() })),
});

export type ImpactNotification = z.infer<typeof ImpactNotificationSchema>;

/**
 * One pending "the impact on this system changed" notification. Recorded in the
 * same transaction as the stored state, so the message is sent (and retried)
 * exactly when the state change is committed.
 */
export const impactNotificationHook = defineHook({
  plugin: pluginMetadata,
  id: "impact.notification-requested",
  version: 1,
  internal: true,
  outbox: true,
  description: "Followers of a downstream system are to be told its impact changed.",
  payload: ImpactNotificationSchema,
});
