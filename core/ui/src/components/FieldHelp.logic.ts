import { DOCS_BASE_PATH } from "@checkstack/common/host";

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
  /** Same-origin docs path, built with `docsPath()` from `@checkstack/common`. */
  docsPath?: string;
}

/**
 * The link of a help entry's `docsPath`: a same-origin docs path built with
 * `docsPath()` from `@checkstack/common` (the only thing that builds docs
 * links), or undefined for anything else, so help data can never point the
 * browser somewhere else.
 */
export function resolveDocsUrl({
  docsPath,
}: {
  docsPath: string | undefined;
}): string | undefined {
  if (!docsPath || !docsPath.startsWith(`${DOCS_BASE_PATH}/`)) return undefined;
  return docsPath;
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
