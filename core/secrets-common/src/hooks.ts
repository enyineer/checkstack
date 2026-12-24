import { pluginMetadata } from "./plugin-metadata";
import { z } from "zod";
import { defineHook } from "@checkstack/common";

/**
 * What can happen to a secret, as announced by `secrets.secret.changed`. The set may
 * GROW (a future "expired" or "moved"): a subscriber MUST ignore a `change` it
 * does not know and must not throw or treat it as one of these. This list is
 * what the platform emits today, not a closed contract on the wire.
 */
export const SECRET_CHANGE_KINDS = ["created", "rotated", "deleted"] as const;
export type SecretChangeKind = (typeof SECRET_CHANGE_KINDS)[number];

export const secretsChangedPayloadSchema = z.object({
  /** Name of the secret that changed. */
  name: z.string().max(200),
  /**
   * What happened to it: one of {@link SECRET_CHANGE_KINDS} today. Open on the
   * wire so a newer emitter's value still parses on an older subscriber;
   * subscribers ignore values they do not recognize.
   */
  change: z.string().min(1).max(64),
});

/**
 * Fired when a secret is created, rotated, or deleted. Defined here (id +
 * payload schema) so consumers reference it without a backend dependency.
 * Consumers (e.g. gitops) subscribe to re-reconcile entities that reference
 * the changed secret. Unknown `change` values must be ignored (see
 * {@link SECRET_CHANGE_KINDS}).
 */
export const secretsChangedHook = defineHook({
  plugin: pluginMetadata,
  id: "secret.changed",
  legacyIds: ["secrets.changed"],
  version: 1,
  description: "A secret was created, replaced or deleted (the name only, never the value).",
  payload: secretsChangedPayloadSchema,
});
