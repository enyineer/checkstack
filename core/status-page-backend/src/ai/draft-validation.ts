import { resolveText, toJsonSchema } from "@checkstack/common";
import {
  findResourceIdPlaceholders,
  type StatusPage,
  type StatusPageProposeInput,
} from "@checkstack/status-page-common";
import {
  computeFieldDiff,
  diffConfig,
  type AiFieldDiff,
  type JsonSchemaNode,
} from "@checkstack/ai-common";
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

/** Fields of a page an update can change, besides the layout, in screen words. */
const SETTING_LABELS = {
  title: "Title",
  slug: "Address",
  visibility: "Who can see it",
  theme: "Theme",
  emailSubscriptionsEnabled: "Email subscriptions",
  emailSubscribersHourlyQuota: "New email subscribers per hour",
  emailVerificationRequired: "Confirm email addresses",
  publishedEnvironmentIds: "Environments",
} as const;

const SETTING_FIELDS = Object.keys(SETTING_LABELS) as Array<keyof typeof SETTING_LABELS>;

/** What a person calls a block: its own label, else the name of its widget. */
export function blockName({
  block,
  registry,
}: {
  block: { type: string; label?: string };
  registry: Pick<WidgetTypeRegistry, "get">;
}): string {
  if (block.label) return block.label;
  const widget = registry.get(block.type);
  return widget ? resolveText(widget.label) : block.type;
}

/** A whole block that came or went: its settings, or the fact alone. */
const whole = (block: { type: string; config?: unknown }): unknown =>
  Object.keys(block.config ?? {}).length > 0 ? block.config : "No settings";

const order = (blocks: ReadonlyArray<{ id: string }>) => blocks.map((b) => b.id).join("\u0000");

/** What an update changes in the draft layout, block by block (keyed by block id). */
export function diffDraftLayout({
  before,
  after,
  registry,
}: {
  before: StatusPage["draftLayout"];
  after: readonly DraftBlock[];
  registry: Pick<WidgetTypeRegistry, "get">;
}): { added: string[]; removed: string[]; changed: string[]; reordered: boolean; diff: AiFieldDiff[] } {
  const old = new Map(before.map((block) => [block.id, block]));
  const next = new Set(after.map((block) => block.id));
  const diff: AiFieldDiff[] = [];
  const added: string[] = [];
  const changed: string[] = [];
  const nameOf = (block: { type: string; label?: string }) => blockName({ block, registry });
  const schemaOf = (type: string): JsonSchemaNode | undefined => {
    const widget = registry.get(type);
    return widget
      ? (toJsonSchema(widget.config.schema, { io: "input" }) as JsonSchemaNode)
      : undefined;
  };
  for (const block of after) {
    const previous = old.get(block.id);
    const schema = schemaOf(block.type);
    if (!previous) {
      added.push(block.id);
      diff.push({
        path: `draftLayout.${block.id}`,
        label: `Block ${nameOf(block)}`,
        before: undefined,
        after: whole(block),
        ...(schema ? { schema } : {}),
      });
      continue;
    }
    const rows: AiFieldDiff[] = [];
    if (previous.type !== block.type) {
      rows.push({
        path: `draftLayout.${block.id}.type`,
        label: `Block ${nameOf(previous)} > Kind`,
        before: nameOf({ type: previous.type }),
        after: nameOf({ type: block.type }),
      });
    }
    if ((previous.label ?? "") !== (block.label ?? "")) {
      rows.push({
        path: `draftLayout.${block.id}.label`,
        label: `Block ${nameOf(previous)} > Label`,
        before: previous.label,
        after: block.label,
      });
    }
    rows.push(
      ...diffConfig({
        before: previous.config ?? {},
        after: block.config ?? {},
        schema,
        path: `draftLayout.${block.id}.config`,
        label: `Block ${nameOf(block)}`,
      }),
    );
    if (rows.length > 0) {
      changed.push(block.id);
      diff.push(...rows);
    }
  }
  const removedBlocks = before.filter((block) => !next.has(block.id));
  for (const block of removedBlocks) {
    const schema = schemaOf(block.type);
    diff.push({
      path: `draftLayout.${block.id}`,
      label: `Block ${nameOf(block)}`,
      before: whole(block),
      after: undefined,
      ...(schema ? { schema } : {}),
    });
  }
  const keptBefore = before.filter((b) => next.has(b.id));
  const keptAfter = after.filter((b) => old.has(b.id));
  const reordered = order(keptBefore) !== order(keptAfter);
  if (reordered) {
    diff.push({
      path: "draftLayout.order",
      label: "Order of the blocks",
      before: keptBefore.map((block) => nameOf(block)),
      after: keptAfter.map((block) => nameOf(block)),
    });
  }
  return { added, removed: removedBlocks.map((block) => block.id), changed, reordered, diff };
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
    diff.push(
      ...computeFieldDiff({
        before: { [field]: current[field] },
        after: { [field]: after },
      }).map((entry) => ({ ...entry, label: SETTING_LABELS[field] })),
    );
  }
  return diff;
}
