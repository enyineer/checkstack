import { declaringPluginId } from "./plugin-arguments";
import { pluginError } from "./plugin-errors";
import type { PluginMetadata } from "./plugin-metadata";

/**
 * Translatable text for plugin DEFINITIONS (route and settings labels,
 * capability titles, strategy names, tour chapters, ...).
 *
 * `Text` is a plain string or a {@link MessageRef}. A plain string is the
 * English text itself and is always valid. A `MessageRef` carries a stable key
 * plus the English default, so a translation provider can be added after 1.0
 * WITHOUT changing any definition type: the host resolves every `Text` through
 * {@link resolveText} (English-only in 1.0).
 */
declare const messageRefBrand: unique symbol;

/**
 * A reference to a translatable message. Create it ONLY with
 * {@link defineMessages}: the brand makes a raw `{ key, default }` literal a
 * type error, so every key is plugin-scoped.
 */
export interface MessageRef {
  /** `<pluginId>.<key>`, stable. A translation catalog is keyed by it. */
  readonly key: string;
  /** The English text; what {@link resolveText} returns in 1.0. */
  readonly default: string;
  readonly [messageRefBrand]: true;
}

/** A user-facing label: a plain English string or a {@link MessageRef}. */
export type Text = string | MessageRef;

/**
 * Declare the translatable messages of a plugin once, in its `*-common`
 * package. Keys are qualified with the plugin id, so two plugins can use the
 * same local key.
 *
 * @example
 * ```ts
 * export const messages = defineMessages({
 *   plugin: pluginMetadata,
 *   messages: { incidents: "Incidents", create: "Create incident" },
 * });
 * // messages.incidents.key === "incident.incidents"
 * const ia = { parent: IaNodes.incidents, label: messages.incidents, icon: "Siren" };
 * ```
 */
export function defineMessages<const T extends Record<string, string>>({
  plugin,
  messages,
}: {
  plugin: Pick<PluginMetadata, "pluginId">;
  messages: T;
}): { readonly [K in keyof T]: MessageRef } {
  const pluginId = declaringPluginId({ plugin, what: "defineMessages", args: { messages } });
  const out: Record<string, MessageRef> = {};
  for (const [key, text] of Object.entries(messages)) {
    if (key.includes(".")) {
      throw pluginError({ code: "CSP310", message: `defineMessages(${pluginId}): message key "${key}" must not contain a dot` });
    }
    const ref = { key: `${pluginId}.${key}`, default: text };
    // Safety net: a ref interpolated into a template string or concatenated
    // renders its English default instead of "[object Object]". Not
    // enumerable, so equality checks and JSON see only `{ key, default }`.
    // Consumers should still call `resolveText` / `useText`.
    Object.defineProperty(ref, "toString", {
      value: () => text,
      enumerable: false,
    });
    out[key] = Object.freeze(ref) as MessageRef;
  }
  return out as { readonly [K in keyof T]: MessageRef };
}

/** True when `value` is a {@link MessageRef} (as opposed to a plain string). */
export function isMessageRef(value: unknown): value is MessageRef {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as { key?: unknown }).key === "string" &&
    typeof (value as { default?: unknown }).default === "string"
  );
}

/**
 * Resolve a {@link Text} to the string to show. English-only in 1.0: a plain
 * string is returned as is and a message ref yields its `default`. Backends
 * and non-React code call this directly; React code uses `useText()` from
 * `@checkstack/frontend-api` so a translation provider can plug in later.
 */
export function resolveText(text: Text): string {
  return typeof text === "string" ? text : text.default;
}

/** `resolveText` for an optional value. */
export function resolveOptionalText(
  text: Text | undefined,
): string | undefined {
  return text === undefined ? undefined : resolveText(text);
}
