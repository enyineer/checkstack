import { z } from "zod";
import { defineHook } from "@checkstack/common";

export const secretsChangedPayloadSchema = z.object({
  /** Name of the secret that changed. */
  name: z.string(),
  /** What happened to it. */
  change: z.enum(["created", "rotated", "deleted"]),
});

export type SecretsChangedPayload = z.infer<typeof secretsChangedPayloadSchema>;

/**
 * Fired when a secret is created, rotated, or deleted. Defined here (id +
 * payload schema) so consumers reference it without a backend dependency.
 * Consumers (e.g. gitops) subscribe to re-reconcile entities that reference
 * the changed secret.
 */
export const secretsChangedHook = defineHook({
  id: "secrets.changed",
  payload: secretsChangedPayloadSchema,
});
