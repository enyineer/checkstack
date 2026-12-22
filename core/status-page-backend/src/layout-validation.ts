import { z } from "zod";
import { resolveText } from "@checkstack/common";
import {
  versionedConfigOf,
  type ConfigRegistryValidator,
} from "@checkstack/backend-api";
import { statusWidgetConfigRegistry } from "@checkstack/status-page-common";
import type { WidgetTypeRegistry } from "./widget-registry";

/**
 * Validation of the block configs of a page layout being written. The SAME
 * widget config schemas the builder renders and `listWidgetTypes` serves are
 * the rule here, in `updateStatusPage` (the security and data boundary) and,
 * through {@link createWidgetConfigValidator}, in the AI dry run.
 */

/** One problem of a layout, with its path from the layout root. */
export interface LayoutIssue {
  path: Array<string | number>;
  message: string;
}

/** A block as it arrives in a write (`config` may be omitted: the defaults). */
export interface LayoutBlockInput {
  type: string;
  config?: unknown;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Key-order independent identity of a block's type and config. */
function blockFingerprint({ type, config }: LayoutBlockInput): string {
  return JSON.stringify([type, config ?? {}], (_key, value: unknown) =>
    isRecord(value)
      ? Object.fromEntries(
          Object.keys(value)
            .toSorted()
            .map((key) => [key, value[key]]),
        )
      : value,
  );
}

function listOf(values: readonly string[]): string {
  return values.length === 0 ? "none are registered" : values.map((v) => `"${v}"`).join(", ");
}

/**
 * Every problem of the layout's block configs at once: an unknown widget type
 * (naming the registered ones), a config that is not an object, a field the
 * widget does not have, and every schema issue (a missing system, a value out
 * of bounds), each at its path (`[index, "config", key]`).
 */
export function validateLayoutConfigs({
  layout,
  stored = [],
  registry,
}: {
  layout: readonly LayoutBlockInput[];
  /**
   * The layout stored now. A block whose type and config are unchanged is not
   * judged again: a page built before a widget's rules were tightened stays
   * editable.
   */
  stored?: readonly LayoutBlockInput[];
  registry: Pick<WidgetTypeRegistry, "get" | "list">;
}): LayoutIssue[] {
  const issues: LayoutIssue[] = [];
  const storedBlocks = new Set(stored.map((block) => blockFingerprint(block)));
  for (const [index, block] of layout.entries()) {
    if (storedBlocks.has(blockFingerprint(block))) continue;
    const widget = registry.get(block.type);
    if (!widget) {
      issues.push({
        path: [index, "type"],
        message: `Unknown widget type "${block.type}". Use one of: ${listOf(
          registry.list().map((w) => w.qualifiedId),
        )}.`,
      });
      continue;
    }
    const config = block.config ?? {};
    const label = resolveText(widget.label);
    if (!isRecord(config)) {
      issues.push({
        path: [index, "config"],
        message: `The ${label} config must be an object of its fields.`,
      });
      continue;
    }
    const { schema } = widget.config;
    if (schema instanceof z.ZodObject) {
      const known = Object.keys(schema.shape);
      for (const key of Object.keys(config)) {
        if (!known.includes(key)) {
          issues.push({
            path: [index, "config", key],
            message: `The ${label} config has no field "${key}". Remove it; the fields are ${listOf(known)}.`,
          });
        }
      }
    }
    const parsed = widget.config.safeValidate(config);
    if (parsed.success) continue;
    for (const issue of parsed.error.issues) {
      if (issue.code === "unrecognized_keys") continue;
      issues.push({
        path: [
          index,
          "config",
          ...issue.path.map((segment) =>
            typeof segment === "number" ? segment : String(segment),
          ),
        ],
        message: issue.message,
      });
    }
  }
  return issues;
}

/** A one-line summary of layout issues for an error message. */
export function describeLayoutIssues(issues: readonly LayoutIssue[]): string {
  const shown = issues
    .slice(0, 5)
    .map((issue) => `block ${issue.path.join(".")}: ${issue.message}`);
  const more = issues.length > shown.length ? ` (and ${issues.length - shown.length} more)` : "";
  return `The layout has invalid widget configs: ${shown.join("; ")}${more}`;
}

/**
 * The validator the AI dry run uses for the `registryConfig` marker on a
 * layout block's `config`: the registered widget's own config schema.
 */
export function createWidgetConfigValidator({
  registry,
}: {
  registry: Pick<WidgetTypeRegistry, "get" | "list">;
}): ConfigRegistryValidator {
  return {
    registry: statusWidgetConfigRegistry,
    schemaOf: ({ typeId }) => registry.get(typeId)?.config.schema,
    configOf: ({ typeId }) =>
      versionedConfigOf({ config: registry.get(typeId)?.config }),
    typeIds: () => registry.list().map((widget) => widget.qualifiedId),
  };
}
