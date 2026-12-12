import { trimTrailingSlashes } from "@checkstack/common";

/**
 * Content of one field-help popover. Structurally identical to
 * `FieldHelp` in `@checkstack/automation-common` (and to the `x-help` JSON
 * Schema extension), so a plugin's shared help data passes straight in. It is
 * redeclared here because the UI kit sits below the plugin packages.
 */
export interface FieldHelpContent {
  /** One sentence: what the field does. */
  summary: string;
  /** Two or three sentences: how it works. */
  details?: string;
  /** A literal example value. */
  example?: string;
  /** Docs page path below the docs root, e.g. `/user-guide/concepts/automations/`. */
  docsPath?: string;
}

/** Public docs root. Paths in help data are relative to it. */
export const DOCS_ROOT_URL = "https://enyineer.github.io/checkstack";

/** Absolute docs URL for a help entry's `docsPath`, or undefined. */
export function resolveDocsUrl({
  docsPath,
  root = DOCS_ROOT_URL,
}: {
  docsPath: string | undefined;
  root?: string;
}): string | undefined {
  if (!docsPath || !docsPath.startsWith("/")) return undefined;
  return `${trimTrailingSlashes(root)}${docsPath}`;
}

/**
 * Narrow an untyped value (a JSON Schema `x-help` extension) to help content.
 * Returns undefined for anything without a non-empty string `summary`.
 */
export function parseFieldHelp(value: unknown): FieldHelpContent | undefined {
  if (value === null || typeof value !== "object") return undefined;
  const record = value as Record<string, unknown>;
  const text = (key: string): string | undefined =>
    typeof record[key] === "string" && (record[key] as string).trim() !== ""
      ? (record[key] as string)
      : undefined;
  const summary = text("summary");
  if (!summary) return undefined;
  return {
    summary,
    details: text("details"),
    example: text("example"),
    docsPath: text("docsPath"),
  };
}
