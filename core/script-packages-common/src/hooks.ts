import { pluginMetadata } from "./plugin-metadata";
import { z } from "zod";
import { defineHook, sandboxPolicySchema } from "@checkstack/common";

/**
 * Payload schema of the `script-packages.changed` hook (below), shared so the
 * satellite-distribution push message and any subscriber agree on the shape.
 * Emitted by the elected installer after a successful install; core instances
 * subscribe in `broadcast` mode and kick their reconciler.
 */
export const ScriptPackagesChangedPayloadSchema = z.object({
  /** The new desired lockfile hash hosts should reconcile to. */
  lockfileHash: z.string(),
});

/**
 * Payload schema of the `script-sandbox.policy-changed` hook (below).
 *
 * Emitted by `script-packages` after a successful `setSandboxPolicy` write.
 * Core instances subscribe in `broadcast` mode (every pod receives it) and
 * each pushes the new policy to its OWN connected satellites - the
 * push-on-change relay. The hook is best-effort liveness; the durable policy
 * row is the source of truth and satellites re-pull the relayed policy on
 * (re)connect (carried in the `authenticated` message).
 */
export const SandboxPolicyChangedPayloadSchema = z.object({
  /** The new fully-resolved global sandbox policy to relay to satellites. */
  policy: sandboxPolicySchema,
});

/** Fired after a successful install; best-effort liveness (the lockfile hash is durable). */
export const scriptPackagesChangedHook = defineHook({
  plugin: pluginMetadata,
  id: "package.changed",
  legacyIds: ["script-packages.changed"],
  version: 1,
  description: "The installed script package set changed.",
  payload: ScriptPackagesChangedPayloadSchema,
});

/** Fired after a successful global sandbox-policy write. */
export const sandboxPolicyChangedHook = defineHook({
  plugin: pluginMetadata,
  id: "sandbox-policy.changed",
  legacyIds: ["script-sandbox.policy-changed"],
  version: 1,
  description: "The script safety settings changed.",
  payload: SandboxPolicyChangedPayloadSchema,
});
