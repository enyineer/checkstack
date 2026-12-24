import { resolveText } from "@checkstack/common";
import {
  findResourceIdPlaceholders,
  type StatusPage,
  type StatusPageProposeInput,
} from "@checkstack/status-page-common";
import type { AiFieldDiff } from "@checkstack/ai-common";
import { computeFieldDiff } from "@checkstack/ai-common";
import { validateLayoutConfigs } from "../layout-validation";
import type { WidgetTypeRegistry } from "../widget-registry";

/** The AI-facing name of the widget catalog tool, as the model calls it. */
export const LIST_WIDGET_TYPES_TOOL = "statuspage_listWidgetTypes";

/** One problem (or warning) of a status page draft: where, what, and how to fix it. */
export interface StatusPageDraftIssue {
  /** Dotted path from the draft root, e.g. `draftLayout.2.config.systemIds`. */
  path: string;
  message: string;
  fix: string;
}

type DraftBlock = NonNullable<StatusPageProposeInput["draftLayout"]>[number];

function joinPath(segments: ReadonlyArray<string | number>): string {
  return segments.map(String).join(".");
}

/**
 * Every problem of the draft's layout at once, against the LIVE widget
 * registry: the same `validateLayoutConfigs` rule `updateStatusPage` enforces
 * (unknown widget type, a config that is not an object, an unknown field,
 * every schema issue such as a missing required field or a value out of
 * bounds), plus any `<resource.type id>` placeholder copied from an
 * `exampleConfig` and never replaced with a real id.
 */
export function validateDraftLayout({
  layout,
  registry,
}: {
  layout: readonly DraftBlock[];
  registry: Pick<WidgetTypeRegistry, "get" | "list">;
}): StatusPageDraftIssue[] {
  const issues: StatusPageDraftIssue[] = [];
  for (const issue of validateLayoutConfigs({ layout, registry })) {
    const [index, field] = issue.path;
    const block = typeof index === "number" ? layout[index] : undefined;
    const fix =
      field === "type"
        ? `Use a widget type id listed by ${LIST_WIDGET_TYPES_TOOL}.`
        : `Shape the config by the configSchema of "${block?.type ?? "the widget"}" from ${LIST_WIDGET_TYPES_TOOL}; its exampleConfig is a complete starting point.`;
    issues.push({
      path: joinPath(["draftLayout", ...issue.path]),
      message: issue.message,
      fix,
    });
  }
  for (const [index, block] of layout.entries()) {
    for (const path of findResourceIdPlaceholders(block.config, [])) {
      issues.push({
        path: joinPath(["draftLayout", index, "config", ...path]),
        message: "This is still an example placeholder, not a real id.",
        fix: "Look the id up (catalog.system ids with catalog_listSystems, catalog.group ids with catalog_listGroups) and put the real id here.",
      });
    }
  }
  return issues;
}

/**
 * Non-blocking advice for a valid layout: a resource-binding widget whose
 * config binds nothing shows nothing on the public page.
 */
export function draftLayoutWarnings({
  layout,
  registry,
}: {
  layout: readonly DraftBlock[];
  registry: Pick<WidgetTypeRegistry, "get">;
}): StatusPageDraftIssue[] {
  const warnings: StatusPageDraftIssue[] = [];
  for (const [index, block] of layout.entries()) {
    const widget = registry.get(block.type);
    if (!widget || widget.binding === "none") continue;
    let bound = 0;
    try {
      bound = widget.boundResources(block.config ?? {}).length;
    } catch {
      continue;
    }
    if (bound === 0) {
      warnings.push({
        path: joinPath(["draftLayout", index, "config"]),
        message: `The ${resolveText(widget.label)} block has no systems or groups yet, so it shows nothing on the page.`,
        fix: "Set its systems or groups (see resourceFields in listWidgetTypes).",
      });
    }
  }
  return warnings;
}

/** Fields of a page an update can change, besides the layout. */
const SETTING_FIELDS = [
  "title",
  "slug",
  "visibility",
  "theme",
  "emailSubscriptionsEnabled",
  "emailSubscribersHourlyQuota",
  "emailVerificationRequired",
  "publishedEnvironmentIds",
] as const;

/** A readable summary of a block for a diff row and a summary line. */
function blockSummary(block: {
  type: string;
  label?: string;
  config?: unknown;
}): Record<string, unknown> {
  return {
    type: block.type,
    ...(block.label ? { label: block.label } : {}),
    config: block.config ?? {},
  };
}

/** What an update changes in the draft layout, block by block (keyed by block id). */
export function diffDraftLayout({
  before,
  after,
}: {
  before: StatusPage["draftLayout"];
  after: readonly DraftBlock[];
}): { added: string[]; removed: string[]; changed: string[]; reordered: boolean; diff: AiFieldDiff[] } {
  const old = new Map(before.map((block) => [block.id, block]));
  const next = new Set(after.map((block) => block.id));
  const diff: AiFieldDiff[] = [];
  const added: string[] = [];
  const changed: string[] = [];
  for (const block of after) {
    const previous = old.get(block.id);
    if (!previous) {
      added.push(block.id);
      diff.push({ path: `draftLayout.${block.id}`, before: undefined, after: blockSummary(block) });
      continue;
    }
    const rows = computeFieldDiff({
      before: blockSummary(previous),
      after: blockSummary(block),
    });
    if (rows.length > 0) {
      changed.push(block.id);
      for (const row of rows) {
        diff.push({ ...row, path: `draftLayout.${block.id}.${row.path}` });
      }
    }
  }
  const removed = before.filter((block) => !next.has(block.id)).map((block) => block.id);
  for (const id of removed) {
    const block = old.get(id);
    diff.push({ path: `draftLayout.${id}`, before: block ? blockSummary(block) : id, after: undefined });
  }
  const keptBefore = before.map((b) => b.id).filter((id) => next.has(id));
  const keptAfter = after.map((b) => b.id).filter((id) => old.has(id));
  const reordered = keptBefore.join("\u0000") !== keptAfter.join("\u0000");
  if (reordered) {
    diff.push({ path: "draftLayout.order", before: keptBefore, after: keptAfter });
  }
  return { added, removed, changed, reordered, diff };
}

/** Before -> after of the page settings an update touches (fields left out keep their value). */
export function diffPageSettings({
  current,
  input,
}: {
  current: StatusPage;
  input: StatusPageProposeInput;
}): AiFieldDiff[] {
  const diff: AiFieldDiff[] = [];
  for (const field of SETTING_FIELDS) {
    const raw = input[field];
    if (raw === undefined) continue;
    // An empty environment list is stored as null ("all environments").
    const after =
      field === "publishedEnvironmentIds" && Array.isArray(raw) && raw.length === 0
        ? null
        : raw;
    diff.push(...computeFieldDiff({ before: { [field]: current[field] }, after: { [field]: after } }));
  }
  return diff;
}
