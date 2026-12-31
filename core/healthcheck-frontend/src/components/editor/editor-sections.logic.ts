/**
 * The editor page's sections: progressive disclosure (which start expanded)
 * and the Save blockers, each anchored to the section and field that holds
 * it. Pure; see `editor-sections.logic.test.ts`.
 */
import { countLabel, issueText, requiredMessage } from "@checkstack/common";
import { thresholdCountsValid } from "../assignments/assignment-editor.logic";
import type { SystemWrite } from "../assignments/staged-systems.logic";
import type { AssignmentDefaults, HealthCheckStrategyDto } from "@checkstack/healthcheck-common";
import { healthCheckEditorSectionAnchor } from "@checkstack/healthcheck-common";
import type { EditorIssue as KitEditorIssue, FieldProblem } from "@checkstack/ui";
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

/** DOM id of a section anchor (`hc-section-<id>`; deep links, e2e). */
export function sectionAnchor(section: EditorSectionId): string {
  return healthCheckEditorSectionAnchor({ section });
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
export type EditorIssue = KitEditorIssue<EditorSectionId>;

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
  /** What the check type's form reports, in the order of its fields. */
  strategyProblems?: ReadonlyArray<FieldProblem>;
  /** entry id -> what that check item's form reports, in the order of its fields. */
  itemProblems?: Readonly<Record<string, ReadonlyArray<FieldProblem>>>;
  /** What Save would write for the assigned systems. */
  systemWrites?: ReadonlyArray<SystemWrite>;
  /** Why the check would test nothing (`checkItemsNote`), if saving is blocked for it. */
  missingItems?: string;
}

/** DOM id of the list of check items. */
export const CHECK_ITEMS_ANCHOR = "hc-items";

/**
 * What the editor says about a check without a check item, or undefined when
 * it has one (or its type offers none). A type whose connection is the check
 * (a port, a certificate) is complete without one: a neutral note. For any
 * other type the check would test nothing, so a NEW check cannot be saved
 * (`blocksSave`); a stored one keeps running and shows the same sentence.
 */
export function checkItemsNote({
  mode,
  strategy,
  itemCount,
  offeredCount,
}: {
  mode: "create" | "edit";
  strategy: Pick<HealthCheckStrategyDto, "connectionIsTheCheck" | "example"> | undefined;
  itemCount: number;
  /** How many kinds of check item the type offers. */
  offeredCount: number;
}): { text: string; tone: "neutral" | "warning"; blocksSave: boolean } | undefined {
  if (!strategy || itemCount > 0 || offeredCount === 0) return undefined;
  if (strategy.connectionIsTheCheck) {
    return {
      text: `This check tests the connection. You can also look at more, for example ${strategy.example}.`,
      tone: "neutral",
      blocksSave: false,
    };
  }
  return {
    text: `Add what this check should look at, for example ${strategy.example}.`,
    tone: "warning",
    blocksSave: mode === "create",
  };
}

/**
 * The warning in the save bar. A new check without a system may be saved, but
 * does not run: said only after the first save attempt or once everything else
 * is filled in, never on a form somebody just opened.
 */
export function saveBarWarning({
  mode,
  systemCount,
  attempted,
  complete,
  itemsNote,
}: {
  mode: "create" | "edit";
  /** Systems the check will run on. */
  systemCount: number;
  /** Save was pressed. */
  attempted: boolean;
  /** Nothing else is missing. */
  complete: boolean;
  itemsNote: ReturnType<typeof checkItemsNote>;
}): { message: string; anchor: string } | undefined {
  if (mode === "edit") {
    return itemsNote?.tone === "warning" ? { message: itemsNote.text, anchor: CHECK_ITEMS_ANCHOR } : undefined;
  }
  return systemCount === 0 && (attempted || complete)
    ? { message: "Choose a system, or it will not run yet.", anchor: "hc-systems" }
    : undefined;
}

/** The collapsed "Rules" section: "No rules yet", "2 rules", "3 rules for 2 check items". */
export function rulesSummary({ ruleCount, itemCount }: { ruleCount: number; itemCount: number }): string {
  if (ruleCount === 0) return "No rules yet";
  const rules = countLabel({ count: ruleCount, singular: "rule" });
  return itemCount > 1 ? `${rules} for ${countLabel({ count: itemCount, singular: "check item" })}` : rules;
}

/** One issue per problem a form reports, or one general issue when it names none. */
function formIssues({
  problems,
  place,
  anchor,
  general,
}: {
  problems: ReadonlyArray<FieldProblem> | undefined;
  place?: string;
  anchor: string;
  general: string;
}): EditorIssue[] {
  if (!problems || problems.length === 0) return [{ section: "what", anchor, message: general }];
  return problems.map((problem) => ({
    section: "what",
    anchor: problem.fieldId ?? anchor,
    message: issueText({ ...(place ? { place } : {}), message: problem.message }),
  }));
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
  strategyProblems,
  itemProblems,
  missingItems,
  systemWrites = [],
}: EditorIssueInput): EditorIssue[] {
  const issues: EditorIssue[] = [];
  const what = sectionAnchor("what");
  if (mode === "create" && !draft.strategyId) {
    issues.push({ section: "what", anchor: what, message: "Choose what to check." });
    return issues;
  }
  if (strategyMissing) {
    issues.push({
      section: "what",
      anchor: what,
      message: `The "${draft.strategyId}" check type is not installed; this check cannot be changed until it is.`,
    });
  }
  if (!strategyConfigValid) {
    issues.push(
      ...formIssues({ problems: strategyProblems, anchor: "hc-strategy-config", general: "Fix the check settings." }),
    );
  }
  if (missingItems) {
    issues.push({ section: "what", anchor: CHECK_ITEMS_ANCHOR, message: missingItems });
  }
  for (const entry of draft.collectors) {
    if (missingItemIds.includes(entry.id)) {
      issues.push({
        section: "what",
        anchor: `hc-item-${entry.id}`,
        message: `The "${entry.collectorId}" check item is not installed; remove it or install its plugin.`,
      });
      continue;
    }
    if (itemConfigValid[entry.id] === false) {
      issues.push(
        ...formIssues({
          problems: itemProblems?.[entry.id],
          place: itemLabel(entry.id),
          anchor: `hc-item-${entry.id}`,
          general: `Fix the settings of ${itemLabel(entry.id)}.`,
        }),
      );
    }
  }
  // After the target: the name follows it until the person types one.
  if (!draft.name.trim()) {
    issues.push({ section: "what", anchor: "hc-name-name", message: requiredMessage({ field: "name" }) });
  }
  for (const entry of draft.collectors) {
    if (itemRulesValid[entry.id] === false) {
      issues.push({ section: "rules", anchor: `hc-rules-${entry.id}`, message: `Fix the rules of ${itemLabel(entry.id)}.` });
    }
  }
  if (!Number.isInteger(draft.intervalSeconds) || draft.intervalSeconds < 1 || draft.intervalSeconds > 30 * 86_400) {
    issues.push({ section: "where", anchor: "hc-schedule-intervalSeconds", message: "Enter how often it runs (1 second to 30 days)." });
  }
  const defaults = draft.assignmentDefaults;
  if (defaults.includeLocal === false && (defaults.satelliteIds?.length ?? 0) === 0) {
    issues.push({ section: "where", anchor: "hc-defaults-locations", message: requiredMessage({ field: "at least one location", verb: "choose" }) });
  }
  if (defaults.stateThresholds && !thresholdCountsValid({ thresholds: defaults.stateThresholds })) {
    issues.push({
      section: "alerting",
      anchor: "hc-defaults-thresholds-degraded",
      message: "Fix the failed-run counts.",
    });
  }
  for (const write of systemWrites) {
    if (write.kind !== "associate" || !write.body.stateThresholds) continue;
    if (thresholdCountsValid({ thresholds: write.body.stateThresholds })) continue;
    issues.push({
      section: "where",
      anchor: "hc-systems",
      message: `Fix the failed-run counts of ${write.systemName || "the new system"}.`,
    });
  }
  if (needsManagedSystem) {
    issues.push({
      section: "where",
      anchor: "hc-systems",
      message: "Assign a system you manage: you can create checks only for your systems.",
    });
  }
  return issues;
}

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
    if (anchor === CHECK_ITEMS_ANCHOR) return { section: "what", anchor };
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

/**
 * Ctrl/Cmd+Enter: run the test. (Ctrl/Cmd+S saves through the kit's
 * `useSaveShortcut`.)
 */
export function isTestShortcut({
  key,
  metaKey,
  ctrlKey,
}: {
  key: string;
  metaKey: boolean;
  ctrlKey: boolean;
}): boolean {
  return (metaKey || ctrlKey) && key === "Enter";
}
