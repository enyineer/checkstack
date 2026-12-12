/**
 * The editor page's sections: progressive disclosure (which start expanded)
 * and the Save blockers, each anchored to the section and field that holds
 * it. Pure; see `editor-sections.logic.test.ts`.
 */
import { thresholdCountsValid } from "../assignments/assignment-editor.logic";
import type { AssignmentDefaults } from "@checkstack/healthcheck-common";
import type { EditorDraft } from "./editor-draft.logic";

export const EDITOR_SECTIONS = ["what", "rules", "where", "alerting", "more"] as const;
export type EditorSectionId = (typeof EDITOR_SECTIONS)[number];

export const SECTION_TITLES: Record<EditorSectionId, string> = {
  what: "What to check",
  rules: "Rules",
  where: "Where it runs",
  alerting: "Alerting",
  more: "More",
};

/** DOM id of a section anchor. */
export function sectionAnchor(section: EditorSectionId): string {
  return `hc-section-${section}`;
}

function hasAlertingDefaults(defaults: AssignmentDefaults): boolean {
  return (
    defaults.stateThresholds !== undefined ||
    (defaults.recoverySeconds !== undefined && defaults.recoverySeconds !== null) ||
    defaults.notificationPolicy !== undefined
  );
}

function hasWhereDefaults(defaults: AssignmentDefaults): boolean {
  return (
    defaults.includeLocal === false ||
    (defaults.satelliteIds?.length ?? 0) > 0 ||
    (defaults.environmentIds !== undefined && defaults.environmentIds !== null)
  );
}

/**
 * Which sections start expanded.
 * - Create, before a type is picked: only "What to check" (the type chips).
 * - Create, after a pick: "What to check" (the type's fields); the others are
 *   one-line summaries with Edit, except "Where it runs" when a system is
 *   already staged (the context the user came from).
 * - Edit: every section holding non-default values.
 */
export function initialExpandedSections({
  mode,
  draft,
  systemCount,
}: {
  mode: "create" | "edit";
  draft: EditorDraft;
  systemCount: number;
}): EditorSectionId[] {
  if (mode === "create") {
    return systemCount > 0 && draft.strategyId ? ["what", "where"] : ["what"];
  }
  const expanded: EditorSectionId[] = ["what"];
  if (draft.collectors.some((entry) => Array.isArray(entry.assertions) && entry.assertions.length > 0)) {
    expanded.push("rules");
  }
  if (systemCount > 0 || hasWhereDefaults(draft.assignmentDefaults)) expanded.push("where");
  if (hasAlertingDefaults(draft.assignmentDefaults)) expanded.push("alerting");
  if (draft.assignmentDefaults.retentionConfig !== undefined) expanded.push("more");
  return expanded;
}

/** A reason Save cannot write the page yet, anchored where it is fixed. */
export interface EditorIssue {
  section: EditorSectionId;
  /** DOM id to jump to (a field, or the section). */
  anchor: string;
  message: string;
}

export interface EditorIssueInput {
  mode: "create" | "edit";
  draft: EditorDraft;
  /** The strategy's config form reports itself valid. */
  strategyConfigValid: boolean;
  /** entry id -> config form valid. */
  itemConfigValid: Readonly<Record<string, boolean>>;
  /** entry id -> rules valid. */
  itemRulesValid: Readonly<Record<string, boolean>>;
  /** Labels of the check items, by entry id. */
  itemLabel: (entryId: string) => string;
  /** The saved strategy is not installed on this instance. */
  strategyMissing: boolean;
  /** Entry ids whose collector is not installed. */
  missingItemIds: ReadonlyArray<string>;
  /** Create without the create capability and no system to create it for. */
  needsManagedSystem: boolean;
}

/** Every Save blocker of the page, in reading order. */
export function editorIssues({
  mode,
  draft,
  strategyConfigValid,
  itemConfigValid,
  itemRulesValid,
  itemLabel,
  strategyMissing,
  missingItemIds,
  needsManagedSystem,
}: EditorIssueInput): EditorIssue[] {
  const issues: EditorIssue[] = [];
  const what = sectionAnchor("what");
  if (mode === "create" && !draft.strategyId) {
    issues.push({ section: "what", anchor: what, message: "Choose what to check" });
    return issues;
  }
  if (strategyMissing) {
    issues.push({
      section: "what",
      anchor: what,
      message: `The "${draft.strategyId}" check type is not installed; this check cannot be changed until it is`,
    });
  }
  if (!draft.name.trim()) {
    issues.push({ section: "what", anchor: "hc-name-name", message: "Enter a name" });
  }
  if (!strategyConfigValid) {
    issues.push({ section: "what", anchor: "hc-strategy-config", message: "Fix the check settings" });
  }
  for (const entry of draft.collectors) {
    if (missingItemIds.includes(entry.id)) {
      issues.push({
        section: "what",
        anchor: `hc-item-${entry.id}`,
        message: `The "${entry.collectorId}" check item is not installed; remove it or install its plugin`,
      });
      continue;
    }
    if (itemConfigValid[entry.id] === false) {
      issues.push({ section: "what", anchor: `hc-item-${entry.id}`, message: `Fix the settings of ${itemLabel(entry.id)}` });
    }
  }
  for (const entry of draft.collectors) {
    if (itemRulesValid[entry.id] === false) {
      issues.push({ section: "rules", anchor: `hc-rules-${entry.id}`, message: `Fix the rules of ${itemLabel(entry.id)}` });
    }
  }
  if (!Number.isInteger(draft.intervalSeconds) || draft.intervalSeconds < 1 || draft.intervalSeconds > 30 * 86_400) {
    issues.push({ section: "where", anchor: "hc-schedule-intervalSeconds", message: "Enter how often it runs (1 second to 30 days)" });
  }
  const defaults = draft.assignmentDefaults;
  if (defaults.includeLocal === false && (defaults.satelliteIds?.length ?? 0) === 0) {
    issues.push({ section: "where", anchor: "hc-defaults-locations", message: "Choose at least one location" });
  }
  if (defaults.stateThresholds && !thresholdCountsValid({ thresholds: defaults.stateThresholds })) {
    issues.push({
      section: "alerting",
      anchor: "hc-defaults-thresholds-degraded",
      message: "Fix the failed-run counts",
    });
  }
  if (needsManagedSystem) {
    issues.push({
      section: "where",
      anchor: "hc-systems",
      message: "Assign a system you manage: you can create checks only for your systems",
    });
  }
  return issues;
}

/** Issues per section (counts on the section index, after the first attempt). */
/**
 * Blocker counts per section. Counts stay hidden (all 0) until `revealed`
 * (the first Save attempt): a fresh form never shows "1 to fix" badges
 * before the user tried to save (critic-3 timing).
 */
export function issuesBySection({
  issues,
  revealed,
}: {
  issues: ReadonlyArray<EditorIssue>;
  revealed: boolean;
}): Record<EditorSectionId, number> {
  const counts: Record<EditorSectionId, number> = { what: 0, rules: 0, where: 0, alerting: 0, more: 0 };
  if (!revealed) return counts;
  for (const issue of issues) counts[issue.section] += 1;
  return counts;
}

/** Where a deep link into the editor lands. */
export interface EditorDeepLink {
  section: EditorSectionId;
  /** DOM id to scroll to. */
  anchor: string;
  /** A system whose settings sheet opens (old per-system tree nodes). */
  systemId?: string;
}

/**
 * Resolves a deep link into the editor: the URL hash (`#hc-section-more`,
 * `#hc-item-<id>`, `#hc-systems`) or a `?node=` value of the former tree
 * editor, so old links (e.g. the Anomalies page's `?node=anomaly-template:<id>`)
 * keep landing on the right place. Unknown values resolve to `undefined`.
 */
export function resolveEditorDeepLink({
  hash,
  node,
}: {
  hash: string;
  node: string | null;
}): EditorDeepLink | undefined {
  const anchor = hash.replace(/^#/, "");
  if (anchor) {
    const section = EDITOR_SECTIONS.find((candidate) => anchor === sectionAnchor(candidate));
    if (section) return { section, anchor };
    if (anchor.startsWith("hc-item-")) return { section: "what", anchor };
    if (anchor.startsWith("hc-rules-")) return { section: "rules", anchor };
    if (anchor === "hc-systems") return { section: "where", anchor };
  }
  if (!node) return undefined;
  const [prefix, rest = "", third] = node.split(":");
  switch (prefix) {
    case "general": {
      return { section: "what", anchor: sectionAnchor("what") };
    }
    case "collector": {
      return rest ? { section: "what", anchor: `hc-item-${rest}` } : undefined;
    }
    case "systems":
    case "assignment-picker":
    case "anomaly": {
      return { section: "where", anchor: "hc-systems" };
    }
    case "assignment": {
      return rest && third
        ? { section: "where", anchor: "hc-systems", systemId: rest }
        : { section: "where", anchor: "hc-systems" };
    }
    case "access":
    case "anomaly-template": {
      return { section: "more", anchor: sectionAnchor("more") };
    }
    default: {
      return undefined;
    }
  }
}

/** The editor's keyboard shortcuts: Ctrl/Cmd+S saves, Ctrl/Cmd+Enter tests. */
export function editorShortcut({
  key,
  metaKey,
  ctrlKey,
}: {
  key: string;
  metaKey: boolean;
  ctrlKey: boolean;
}): "save" | "test" | undefined {
  if (!(metaKey || ctrlKey)) return undefined;
  if (key === "s" || key === "S") return "save";
  if (key === "Enter") return "test";
  return undefined;
}

/**
 * Where a scrolled-to anchor lands. A field is centred; an element taller than
 * about half the visible area (a whole section) aligns its top, so its heading
 * stays in view instead of being scrolled past.
 */
export function anchorScrollBlock({
  elementHeight,
  viewportHeight,
}: {
  elementHeight: number;
  viewportHeight: number;
}): "center" | "start" {
  return elementHeight > viewportHeight / 2 ? "start" : "center";
}

/**
 * The footer's Save button: "Save" / "Retry" in edit ("No changes", disabled,
 * when nothing changed and nothing failed); "Save and start" / "Save without
 * running" in create.
 */
export function saveButtonState({
  mode,
  dirty,
  failedCount,
  systemCount,
}: {
  mode: "create" | "edit";
  dirty: boolean;
  failedCount: number;
  systemCount: number;
}): { label: string; enabled: boolean } {
  if (mode === "edit") {
    if (failedCount > 0) return { label: "Retry", enabled: true };
    return dirty ? { label: "Save", enabled: true } : { label: "No changes", enabled: false };
  }
  return { label: systemCount === 0 ? "Save without running" : "Save and start", enabled: true };
}

/** `text` cut at a word boundary to at most `max` characters, with an ellipsis. */
export function shortenAtWord({ text, max }: { text: string; max: number }): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 3);
  // A cut right before a space ends on a whole word already.
  const space = text.charAt(cut.length) === " " ? cut.length : cut.lastIndexOf(" ");
  let head = space > max / 2 ? cut.slice(0, space) : cut;
  // Drop trailing punctuation and spaces before the ellipsis.
  while (head.length > 0 && " ,;:.(-".includes(head.at(-1) ?? "")) head = head.slice(0, -1);
  return `${head}...`;
}

/**
 * The section being read: the last one (in page order) whose top is at or
 * above `offset` from the top of the viewport; the first when none is. When
 * the page is scrolled to its end the last section is the one being read,
 * even if it is too short for its top to reach the offset.
 */
export function activeSectionAt<Id extends string>({
  tops,
  offset,
  atBottom = false,
}: {
  /** Each section's top, relative to the viewport, in page order. */
  tops: ReadonlyArray<{ id: Id; top: number }>;
  offset: number;
  atBottom?: boolean;
}): Id | undefined {
  if (atBottom && tops.length > 0) return tops.at(-1)?.id;
  let active = tops[0]?.id;
  for (const { id, top } of tops) if (top <= offset) active = id;
  return active;
}
