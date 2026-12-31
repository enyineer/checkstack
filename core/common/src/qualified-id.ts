import { declaringPluginId } from "./plugin-arguments";
import { pluginError } from "./plugin-errors";
import type { PluginMetadata } from "./plugin-metadata";
import { z } from "zod";

/**
 * A plugin-qualified id: `<pluginId>.<localId>`. The prefix says WHO
 * contributed the entry, so two plugins can both ship a `"default"` and a third
 * party can never squat or spoof an id another plugin owns.
 *
 * A plugin id never contains a dot (`pluginIdSchema`: lowercase letters,
 * numbers and single dashes), so the FIRST dot always separates the owner from
 * the local id, and the local id may itself contain dots.
 */
export type QualifiedId = `${string}.${string}`;

/** The most characters a qualified id may carry (a persisted, indexed key). */
export const MAX_QUALIFIED_ID_CHARS = 200;

/** Zod schema for a qualified id: bounded, with a non-empty owner and local part. */
export const qualifiedIdSchema = z
  .string()
  .min(3)
  .max(MAX_QUALIFIED_ID_CHARS)
  .regex(/^[^.\s]+\.\S+$/, "Expected a qualified id: <pluginId>.<localId>");

/** `qualifyId({ pluginId: "slo", localId: "burn" })` -> `"slo.burn"`. */
export function qualifyId({
  pluginId,
  localId,
}: {
  pluginId: string;
  localId: string;
}): QualifiedId {
  if (pluginId.length === 0 || pluginId.includes(".")) {
    throw pluginError({ code: "CSP304", message: `qualifyId: plugin id "${pluginId}" must be non-empty and contain no dot` });
  }
  if (localId.length === 0) {
    throw pluginError({ code: "CSP304", message: `qualifyId: local id of plugin "${pluginId}" is empty` });
  }
  return `${pluginId}.${localId}`;
}

/** Split a qualified id at its first dot; `undefined` when it has no owner part. */
export function parseQualifiedId({
  id,
}: {
  id: string;
}): { pluginId: string; localId: string } | undefined {
  const dot = id.indexOf(".");
  if (dot <= 0 || dot === id.length - 1) return undefined;
  return { pluginId: id.slice(0, dot), localId: id.slice(dot + 1) };
}

/** True when `id` is `<pluginId>.<something>`. */
export function isQualifiedBy({
  id,
  pluginId,
}: {
  id: string;
  pluginId: string;
}): boolean {
  return parseQualifiedId({ id })?.pluginId === pluginId;
}

/**
 * Throw unless `id` is prefixed by the contributing plugin's id (or by one of
 * `allowedNamespaces`, the explicit alias list a plugin declares when it keeps
 * ids that predate it, for example the status-page built-ins that keep their
 * `statuspage.*` ids). This is the spoofing check: plugin X cannot register
 * `healthcheck.health`.
 */
export function assertQualifiedBy({
  id,
  pluginId,
  kind,
  allowedNamespaces = [],
}: {
  id: string;
  pluginId: string;
  /** What the id names, for the message ("embed widget", "command"). */
  kind: string;
  allowedNamespaces?: readonly string[];
}): void {
  const parsed = parseQualifiedId({ id });
  if (!parsed) {
    throw pluginError({ code: "CSP302", message: `Plugin '${pluginId}': ${kind} id "${id}" must be qualified as "${pluginId}.<id>".` });
  }
  if (parsed.pluginId === pluginId) return;
  if (allowedNamespaces.includes(parsed.pluginId)) return;
  throw pluginError({ code: "CSP302", message: `Plugin '${pluginId}': ${kind} id "${id}" is in the namespace of plugin '${parsed.pluginId}'. ` +
      `A plugin may only contribute ids prefixed "${pluginId}.".` });
}

/** The plugin that declares something: its `pluginMetadata`. */
export type DeclaringPlugin = Pick<PluginMetadata, "pluginId">;

/**
 * The full id of something a plugin DECLARES (a hook, a slot, an extension
 * point, a service, ...): `<pluginId>.<id>`. Every `define*` / `create*` helper
 * takes `{ plugin: pluginMetadata, id }` and calls this, so the plugin id is
 * written once, in `plugin-metadata.ts`, and never repeated in a string.
 */
export function declaredId({
  plugin,
  id,
  what,
}: {
  plugin: DeclaringPlugin;
  /** The local id, without the plugin id. */
  id: string;
  /** The helper, for the message: `defineHook`, `createSlot`. */
  what: string;
}): QualifiedId {
  const qualified: QualifiedId = `${declaringPluginId({ plugin, what, args: { id } })}.${id}`;
  assertDottedId({ id: qualified, what });
  return qualified;
}

const DOTTED_ID = /^[a-z][a-zA-Z0-9-]*(\.[a-z][a-zA-Z0-9-]*)+$/;

/**
 * Throw unless `id` is `<pluginId>.<name>` (more dotted parts are fine; each
 * part starts with a lowercase letter and holds letters, digits and hyphens).
 *
 * For the ids a plugin mints for something it DECLARES (a hook, a slot, an
 * extension point, a service, an api, a field kind). They name persisted queues
 * and process-wide registry keys, so a bare `"feed"` collides with the next
 * plugin that has the same idea, and it cannot be renamed once released.
 */
export function assertDottedId({
  id,
  what,
}: {
  id: string;
  /** What the id names, with its helper: `defineHook`, `createSlot`. */
  what: string;
}): void {
  if (id.length <= MAX_QUALIFIED_ID_CHARS && DOTTED_ID.test(id)) return;
  throw pluginError({
    code: "CSP301",
    message:
      `${what}: "${id}" is not a valid id. It is built from the plugin id and the \`id\` you pass, for example "acme-weather.stations": ` +
      `parts separated by dots, each starting with a lowercase letter and holding only letters, digits and hyphens.`,
  });
}
