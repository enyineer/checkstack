import {
  describeRulePath,
  withoutUnfinishedRules,
  type SkippedRule,
} from "@checkstack/common";
import type { CollectorConfigEntry } from "./schemas";

/**
 * Test-run helpers (UX re-check N4): a test skips the rules the user has not
 * finished yet instead of refusing the whole draft, and an issue that still
 * blocks the run names the rule in words, never as `collectors.0.assertions.1
 * .rules.0.value`.
 */

/** The draft's check items without their unfinished rules, and what was skipped. */
export function draftForTest({
  collectors,
  collectorLabel,
}: {
  collectors: readonly CollectorConfigEntry[];
  collectorLabel: (entry: CollectorConfigEntry) => string;
}): { collectors: CollectorConfigEntry[]; skipped: string[] } {
  const skipped: string[] = [];
  const cleaned = collectors.map((entry) => {
    if (!entry.assertions) return entry;
    const result = withoutUnfinishedRules({ items: entry.assertions });
    skipped.push(
      ...result.skipped.map(
        (rule: SkippedRule) => `${collectorLabel(entry)}: ${rule.message}`,
      ),
    );
    return { ...entry, assertions: result.items };
  });
  return { collectors: cleaned, skipped };
}

/**
 * "HTTP request: Rule 1 in group "Any of": Enter the expected value." for an
 * issue at `collectors.0.assertions.1.rules.0.value`; any other path keeps its
 * message with a readable field name.
 */
export function describeDraftIssue({
  issue,
  collectors,
  collectorLabel,
}: {
  issue: { path: ReadonlyArray<string | number>; message: string };
  collectors: readonly CollectorConfigEntry[];
  collectorLabel: (entry: CollectorConfigEntry) => string;
}): string {
  const [root, collectorIndex, section, ...rest] = issue.path;
  if (root === "collectors" && typeof collectorIndex === "number") {
    const entry = collectors[collectorIndex];
    const label = entry ? collectorLabel(entry) : `Check item ${collectorIndex + 1}`;
    if (section === "assertions" && entry?.assertions) {
      const rule = describeRulePath({ items: entry.assertions, path: rest });
      if (rule) return `${label}: ${rule}: ${issue.message}`;
    }
    return `${label}: ${issue.message}`;
  }
  return issue.message;
}
