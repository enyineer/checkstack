import type { AiPreviewSpec } from "./types";

/** A `{input.path}` / `{current.path}` placeholder of a preview summary. */
export interface PreviewPlaceholder {
  scope: "input" | "current";
  path: string;
}

const PLACEHOLDER = /\{(input|current)\.([A-Za-z0-9_.-]+)(?:\?([^{}]*))?\}/g;
const OPTIONAL_GROUP = /\[([^[\]]*)\]/g;

/** Read a dotted path (`systemIds.length`, `data.name`) from a value; undefined when absent. */
export function readPreviewPath({
  root,
  path,
}: {
  root: unknown;
  path: string;
}): unknown {
  let value: unknown = root;
  for (const segment of path.split(".")) {
    if (value === undefined || value === null) return undefined;
    if (segment === "length" && Array.isArray(value)) {
      value = value.length;
      continue;
    }
    if (typeof value !== "object") return undefined;
    value = (value as Record<string, unknown>)[segment];
  }
  return value;
}

function isEmpty(value: unknown): boolean {
  return (
    value === undefined || value === null || value === "" || value === false
  );
}

function formatValue(value: unknown): string {
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "object" && value !== null) return JSON.stringify(value);
  return String(value);
}

/** Every placeholder in a summary template, in order. */
export function extractPreviewPlaceholders({
  template,
}: {
  template: string;
}): PreviewPlaceholder[] {
  return [...template.matchAll(PLACEHOLDER)].map((match) => ({
    scope: match[1] as PreviewPlaceholder["scope"],
    path: match[2],
  }));
}

/**
 * Fill a preview summary template (see {@link AiPreviewSpec}). Pure and total:
 * a `[...]` group is dropped when any placeholder inside it is empty, any other
 * empty placeholder renders as `?`.
 */
export function renderPreviewSummary({
  template,
  input,
  current,
}: {
  template: string;
  input: unknown;
  current?: unknown;
}): string {
  const fill = ({
    text,
    optional,
  }: {
    text: string;
    optional: boolean;
  }): string | undefined => {
    let dropped = false;
    const filled = text.replaceAll(
      PLACEHOLDER,
      (_match, scope: string, path: string, whenSet: string | undefined) => {
        const value = readPreviewPath({
          root: scope === "input" ? input : current,
          path,
        });
        // `{input.flag? text}` prints the text only when the value is set.
        if (whenSet !== undefined) return isEmpty(value) ? "" : whenSet;
        if (isEmpty(value)) {
          if (optional) dropped = true;
          return "?";
        }
        return formatValue(value);
      },
    );
    return dropped ? undefined : filled;
  };
  const withGroups = template.replaceAll(
    OPTIONAL_GROUP,
    (_group, inner: string) => fill({ text: inner, optional: true }) ?? "",
  );
  return fill({ text: withGroups, optional: false }) ?? withGroups;
}

/** Problems with a preview spec's own content (see `check:ai-exposure`). */
export function auditPreviewSpec({
  preview,
}: {
  preview: AiPreviewSpec;
}): string[] {
  const problems: string[] = [];
  if (typeof preview.summary !== "string" || preview.summary.trim() === "") {
    problems.push("`ai.preview.summary` must be a non-empty string");
    return problems;
  }
  const placeholders = extractPreviewPlaceholders({
    template: preview.summary,
  });
  if (
    placeholders.some((placeholder) => placeholder.scope === "current") &&
    preview.current === undefined
  ) {
    problems.push(
      "`ai.preview.summary` uses {current.*} but `ai.preview.current` is not set",
    );
  }
  if (preview.diff !== undefined) {
    if (preview.current === undefined) {
      problems.push("`ai.preview.diff` needs `ai.preview.current`");
    }
    if (Object.keys(preview.diff).length === 0) {
      problems.push("`ai.preview.diff` must name at least one field");
    }
  }
  if (preview.current !== undefined) {
    if (preview.current.procedure.trim() === "") {
      problems.push("`ai.preview.current.procedure` must name a read procedure");
    }
    if (preview.current.notFound.trim() === "") {
      problems.push("`ai.preview.current.notFound` must explain how to find a valid id");
    }
  }
  return problems;
}
