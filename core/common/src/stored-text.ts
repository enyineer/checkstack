import { z } from "zod";
import { isMessageRef, resolveText, type MessageRef, type Text } from "./text";

/**
 * Translatable text that is STORED (a problem story, a frozen label): a
 * message key, its English default and optional parameters. Unlike a
 * {@link MessageRef} (which lives in plugin definitions and is created only by
 * `defineMessages`), a `StoredText` is plain JSON that survives a database
 * round trip, so a stored sentence can be re-translated later without
 * rewriting rows.
 *
 * The `default` may contain `{name}` placeholders that are filled from
 * `params` (see {@link resolveStoredText}).
 */
export const StoredTextSchema = z.object({
  /** `<pluginId>.<key>`, stable. A translation catalog is keyed by it. */
  key: z.string().min(1).max(200),
  /** The English text, with optional `{param}` placeholders. */
  default: z.string().max(1000),
  params: z
    .record(z.string().max(100), z.union([z.string().max(500), z.number()]))
    .optional(),
});
export type StoredText = z.infer<typeof StoredTextSchema>;

/** Freeze a message ref (plus the values of its `{param}` placeholders) for storage. */
export function toStoredText({
  ref,
  params,
}: {
  ref: MessageRef;
  params?: Record<string, string | number>;
}): StoredText {
  return {
    key: ref.key,
    default: ref.default,
    ...(params && Object.keys(params).length > 0 ? { params } : {}),
  };
}

/** Fill `{name}` placeholders of `template` from `params`; an unknown name stays as written. */
export function fillTextParams({
  template,
  params,
}: {
  template: string;
  params?: Record<string, string | number>;
}): string {
  if (!params) return template;
  return template.replaceAll(/\{([A-Za-z0-9_]+)\}/g, (whole, name: string) => {
    const value = params[name];
    return value === undefined ? whole : String(value);
  });
}

/**
 * The string to show for a stored text. English-only in 1.0: the default with
 * its parameters filled in. React code uses `useText()`, which also routes the
 * key through a translation provider.
 */
export function resolveStoredText(text: StoredText): string {
  return fillTextParams({ template: text.default, params: text.params });
}

/** True when `value` has the stored-text shape (a key, a default, optional params). */
export function isStoredText(value: unknown): value is StoredText {
  return StoredTextSchema.safeParse(value).success;
}

/** A definition {@link Text} or a stored text: what a renderer may be handed. */
export type AnyText = Text | StoredText;

/** Resolve either kind of text in English (backends, notifications, AI tools). */
export function resolveAnyText(text: AnyText): string {
  if (typeof text === "string") return text;
  if (isMessageRef(text) && !("params" in text)) return resolveText(text);
  return resolveStoredText(text as StoredText);
}
