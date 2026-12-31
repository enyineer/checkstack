/**
 * Pure helpers of the status-page builder's widget config editor: which keys
 * the shared form renders, and where server validation issues of a layout
 * belong. No widget id is special-cased: everything comes from the widget's
 * served config schema and its declared editor parts.
 */

import type { StatusPageBlock } from "@checkstack/status-page-common";
import { applySchemaDefaults, isDeepEqual, type JsonSchema } from "@checkstack/ui";

type JsonObject = Readonly<Record<string, unknown>>;

/** A block's config as the object of its fields (a stored non-object is empty). */
export function configOf(block: StatusPageBlock): Record<string, unknown> {
  const config: unknown = block.config;
  return typeof config === "object" && config !== null && !Array.isArray(config)
    ? Object.fromEntries(Object.entries(config))
    : {};
}

/** Block-level message key (not a config field): an unknown widget type. */
export const BLOCK_ERROR_KEY = "";

/**
 * The widget's config schema without the keys a contributed editor part
 * edits, for the shared form. `required` drops them too, so the form does not
 * flag a key it cannot show.
 */
export function schemaWithoutKeys({
  schema,
  keys,
}: {
  schema: JsonObject;
  keys: readonly string[];
}): Record<string, unknown> {
  if (keys.length === 0) return { ...schema };
  const owned = new Set(keys);
  const properties = (schema.properties ?? {}) as Record<string, unknown>;
  const required = Array.isArray(schema.required)
    ? (schema.required as unknown[]).filter(
        (key): key is string => typeof key === "string" && !owned.has(key),
      )
    : undefined;
  return {
    ...schema,
    properties: Object.fromEntries(
      Object.entries(properties).filter(([key]) => !owned.has(key)),
    ),
    ...(required === undefined ? {} : { required }),
  };
}

/** Whether a served config schema has any field at all. */
export function hasConfigFields(schema: JsonObject): boolean {
  const properties = schema.properties;
  return (
    typeof properties === "object" &&
    properties !== null &&
    Object.keys(properties).length > 0
  );
}

/** One validation issue as `updateStatusPage` reports it. */
export interface LayoutServerIssue {
  path: ReadonlyArray<string | number>;
  message: string;
}

/**
 * Sort a layout's server issues by block: `draftLayout.<i>.config.<path>`
 * goes to block `i` under the config path, `draftLayout.<i>.type` to the
 * block itself ({@link BLOCK_ERROR_KEY}). Anything else is `unmapped`, shown
 * in the page's error summary.
 */
export function layoutIssuesByBlock({
  issues,
  blockIds,
}: {
  issues: readonly LayoutServerIssue[];
  blockIds: readonly string[];
}): { byBlock: Record<string, Record<string, string>>; unmapped: string[] } {
  const byBlock: Record<string, Record<string, string>> = {};
  const unmapped: string[] = [];
  for (const issue of issues) {
    const [root, index, area, ...rest] = issue.path;
    const blockId =
      root === "draftLayout" && index !== undefined
        ? blockIds[Number(index)]
        : undefined;
    if (blockId === undefined) {
      unmapped.push(issue.message);
      continue;
    }
    const key = area === "config" && rest.length > 0 ? rest.map(String).join(".") : BLOCK_ERROR_KEY;
    const errors = (byBlock[blockId] ??= {});
    errors[key] ??= issue.message;
  }
  return { byBlock, unmapped };
}

/**
 * Fill each block's widget defaults into its config (only missing keys), so
 * the editor's baseline already holds what the config form would add on
 * mount and a pristine page is not "unsaved" (UX critic M8). Blocks whose
 * schema is unknown are kept as they are. Pure.
 */
export function withWidgetDefaults<
  TBlock extends { type: string; config?: unknown },
>({
  blocks,
  schemaOf,
}: {
  blocks: readonly TBlock[];
  schemaOf: (type: string) => JsonSchema | undefined;
}): TBlock[] {
  return blocks.map((block) => {
    const schema = schemaOf(block.type);
    if (!schema) return block;
    const config =
      typeof block.config === "object" &&
      block.config !== null &&
      !Array.isArray(block.config)
        ? Object.fromEntries(Object.entries(block.config))
        : {};
    const filled = applySchemaDefaults({ schema, value: config });
    return filled.changed ? { ...block, config: filled.value } : block;
  });
}

/** How the builder preview shows one block. */
export type PreviewSource = "config" | "resolved" | "unsaved" | "loading";

/**
 * Pick how to preview a block (UX critic M8: the preview showed "(live on
 * published page)" boxes, never real data):
 * - "config": the widget renders from its config alone (text, links), so the
 *   preview follows every keystroke;
 * - "resolved": the block is unchanged since the last save, so the saved
 *   draft's real data (resolved server-side) is exactly what it shows;
 * - "unsaved": new or edited since the last save: save the draft to see data;
 * - "loading": unchanged, but the resolved preview has not arrived.
 * Pure.
 */
export function previewSource({
  block,
  saved,
  resolved,
  previewFromConfig,
}: {
  block: unknown;
  saved: unknown;
  resolved: boolean;
  previewFromConfig: boolean;
}): PreviewSource {
  if (previewFromConfig) return "config";
  if (saved === undefined || !isDeepEqual(block, saved)) return "unsaved";
  return resolved ? "resolved" : "loading";
}
