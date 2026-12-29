import { z } from "zod";

/**
 * Valid characters for a secret name: must start with a letter, then
 * letters, digits, underscores, and hyphens. This is the canonical
 * definition for the whole platform.
 *
 * Must stay in sync with the capture group in {@link SECRET_TEMPLATE_REGEX}.
 */
export const SECRET_NAME_REGEX = /^[a-zA-Z][a-zA-Z0-9_-]*$/;

/**
 * Zod schema for validating secret names at creation time.
 * Ensures the name can be referenced via `${{ secrets.NAME }}`.
 */
export const secretNameSchema = z
  .string()
  .min(1)
  .max(63)
  .regex(
    SECRET_NAME_REGEX,
    "Secret names must start with a letter and contain only letters, digits, underscores, or hyphens",
  );

export type SecretName = z.infer<typeof secretNameSchema>;

/**
 * Regex matching `${{ secrets.NAME }}` template expressions in strings.
 * Captures the secret name in group 1. Global so multiple occurrences in
 * a single string are matched.
 *
 * @example
 * "${{ secrets.DB_PASS }}"; // captures "DB_PASS"
 * "postgres://u:${{ secrets.PASS }}@${{ secrets.HOST }}/db"; // captures "PASS", "HOST"
 */
export const SECRET_TEMPLATE_REGEX =
  /\$\{\{\s*secrets\.([a-zA-Z0-9_-]+)\s*\}\}/g;

/**
 * Zod schema for validating secret template strings.
 * Matches strings containing at least one `${{ secrets.NAME }}` pattern.
 */
export const secretTemplateSchema = z.string().regex(
  /\$\{\{\s*secrets\.[a-zA-Z0-9_-]+\s*\}\}/,
  "Must contain a ${{ secrets.NAME }} reference",
);

/**
 * Whether a string is (contains) a `${{ secrets.NAME }}` reference - a pointer
 * to a named secret in the active backend, resolved at run time. The canonical
 * check for the whole platform (the extraction channels and resolvers share
 * it instead of each re-deriving the regex test).
 */
export function isSecretReference(value: string): boolean {
  SECRET_TEMPLATE_REGEX.lastIndex = 0;
  return SECRET_TEMPLATE_REGEX.test(value);
}

/**
 * The parts of a text: every `${{ secrets.NAME }}` on its own, and what stands
 * between them. Joined again they are the text.
 */
export function splitSecretReferences(
  value: string,
): Array<{ text: string; isReference: boolean }> {
  // With a capture group around it, the separator is every second item.
  return value
    .split(/(\$\{\{\s*secrets\.[a-zA-Z0-9_-]+\s*\}\})/)
    .map((text, index) => ({ text, isReference: index % 2 === 1 }));
}

/** An auth scheme in front of a value; it says how a secret is sent, not what it is. */
const AUTH_SCHEME = /^(?:bearer|basic|token)$/i;

/**
 * Hide the literal text of a secret value and keep every `${{ secrets.NAME }}`
 * in it readable, so whoever reads it sees WHICH stored secret is used. Text next
 * to a reference may be a secret itself, so all of it is hidden except white
 * space and an auth scheme in front. `literals` are the texts that were hidden.
 */
export function maskAroundSecretReferences({
  value,
  mask,
}: {
  value: string;
  mask: string;
}): { text: string; literals: string[] } {
  const literals: string[] = [];
  const parts = splitSecretReferences(value);
  const text = parts
    .map((part, index) => {
      const literal = part.text.trim();
      if (part.isReference || literal === "" || literal === mask) return part.text;
      if (index === 0 && parts.length > 1 && AUTH_SCHEME.test(literal)) return part.text;
      literals.push(literal);
      return mask;
    })
    .join("");
  return { text, literals };
}

// ── Config-secret extraction markers ────────────────────────────────────────
// A config-secret EXTRACTION channel (health-check strategy/collector configs,
// integration connection configs) replaces an operator-typed INLINE secret with
// an opaque MARKER `${prefix}${secretId}` in the stored config; the real value
// lives in an internal secret keyed by the channel. The marker prefix is
// per-channel (e.g. "__connref__:" for released integration connections), so
// these primitives take it as an argument. `secretId` is the field's stable
// `x-secret-id` - the marker never carries the field's name or position.

/** Build a config-secret marker for a channel prefix + stable secret id. */
export function configSecretMarker(prefix: string, secretId: string): string {
  return `${prefix}${secretId}`;
}

/** Whether a value is a marker for the given channel prefix. */
export function isConfigSecretMarker(prefix: string, value: string): boolean {
  return value.startsWith(prefix);
}

/** The stable secret id embedded in a marker for the given channel prefix. */
export function readConfigSecretMarkerId(prefix: string, marker: string): string {
  return marker.slice(prefix.length);
}

/**
 * Recursively walks a value and collects all unique secret names
 * referenced via `${{ secrets.NAME }}` patterns in string values.
 *
 * @returns Deduplicated array of secret names found in the value tree.
 */
export function collectSecretNames({ value }: { value: unknown }): string[] {
  const names = new Set<string>();
  collectFromValue(value, names);
  return [...names];
}

function collectFromValue(value: unknown, names: Set<string>): void {
  if (value === null || value === undefined) {
    return;
  }

  if (typeof value === "string") {
    SECRET_TEMPLATE_REGEX.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = SECRET_TEMPLATE_REGEX.exec(value)) !== null) {
      names.add(match[1]);
    }
    return;
  }

  if (Array.isArray(value)) {
    for (const item of value) {
      collectFromValue(item, names);
    }
    return;
  }

  if (typeof value === "object") {
    for (const val of Object.values(value)) {
      collectFromValue(val, names);
    }
  }
}
