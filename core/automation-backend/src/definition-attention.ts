/**
 * "Automation needs attention": a STORED automation that refers to something
 * that can never resolve (a field its trigger does not have, a removed trigger
 * or action) never fires or fails every run, and nobody is told until they
 * open the editor. This module checks stored definitions with the validator the
 * editor and every save use (`collectDefinitionIssues`) and reports the result
 * through the platform's problem mechanism, which is shared state: every pod
 * answers the same and the admin finds it where problems already are.
 *
 * Checked at boot (one pod, idempotent) and after every save. A list or detail
 * read never validates; it asks the problem store for the open ones.
 */
import { extractErrorMessage, toStoredText } from "@checkstack/common";
import type { Logger } from "@checkstack/backend-api";
import {
  automationProblemMessages,
  automationStoryLink,
  type automationDefinitionBrokenProblem,
} from "@checkstack/automation-common";
import type { ProblemKindHandle } from "@checkstack/problems-backend-api";
import type { ProblemKeyOf, ProblemEvidenceOf, ProblemStoryInput } from "@checkstack/problems-common";
import type { DefinitionIssue } from "./validate-definition";

type BrokenKey = ProblemKeyOf<typeof automationDefinitionBrokenProblem>;
type BrokenEvidence = ProblemEvidenceOf<typeof automationDefinitionBrokenProblem>;
export type BrokenHandle = Pick<
  ProblemKindHandle<BrokenKey, BrokenEvidence>,
  "report" | "findActiveMany" | "dedupeKeyOf"
>;

/** Most reasons one problem carries; the rest are counted, not listed. */
const MAX_REASONS = 10;

function ordinal({ index }: { index: number }): number {
  return index + 1;
}

/** Where in an automation an issue sits, in the words of the editor. */
export function describeIssueLocation({ path }: { path: ReadonlyArray<string | number> }): string {
  const [section, index] = path;
  if (section === "triggers" && typeof index === "number") {
    return `When ${ordinal({ index })}`;
  }
  if (section === "conditions" && typeof index === "number") {
    return `Condition ${ordinal({ index })}`;
  }
  if (section === "actions" && typeof index === "number") {
    return `Step ${ordinal({ index })}`;
  }
  return "Automation";
}

/** One plain sentence: where it is and what is wrong. */
export function describeIssue({ issue }: { issue: DefinitionIssue }): string {
  const where = describeIssueLocation({ path: issue.path });
  const message = issue.message.trim();
  return `${where}: ${message}${/[.!?]$/.test(message) ? "" : "."}`;
}

/** The reasons an automation needs attention; empty when the definition is fine. */
export function attentionReasons({ issues }: { issues: readonly DefinitionIssue[] }): string[] {
  const reasons = [...new Set(issues.map((issue) => describeIssue({ issue })))];
  if (reasons.length <= MAX_REASONS) return reasons;
  const hidden = reasons.length - MAX_REASONS;
  return [...reasons.slice(0, MAX_REASONS), `${hidden} more problems of the same kind.`];
}

/** The reasons as the problem's `summary` text, and back (list reads only the summary). */
export function reasonsToSummary({ reasons }: { reasons: readonly string[] }): string {
  return reasons.join("\n");
}
export function summaryToReasons({ summary }: { summary: string | null }): string[] {
  return (summary ?? "").split("\n").filter((line) => line.length > 0);
}

/** A story fact holds at most 200 characters; a long reason is cut with an ellipsis. */
export function capFactValue({ text }: { text: string }): string {
  const MAX = 200;
  return text.length <= MAX ? text : `${text.slice(0, MAX - 1)}…`;
}

export function buildStory({
  automationId,
  automationName,
  reasons,
}: {
  automationId: string;
  automationName: string;
  reasons: readonly string[];
}): ProblemStoryInput {
  const m = automationProblemMessages;
  return {
    headline: toStoredText({
      ref: m.brokenHeadline,
      params: { automation: `'${automationName}'` },
    }),
    findings: [
      {
        id: "definition",
        symptom: toStoredText({ ref: m.brokenSymptom }),
        items: reasons.map((reason, index) => ({
          id: `reason-${index}`,
          label: toStoredText({ ref: m.brokenFactWhat }),
          state: "failing" as const,
          facts: [{ field: toStoredText({ ref: m.brokenFactWhere }), value: capFactValue({ text: reason }) }],
        })),
      },
    ],
    links: [
      automationStoryLink({ automationId, automationName, role: "subject" }),
      automationStoryLink({
        automationId,
        automationName,
        role: "primary",
        label: toStoredText({ ref: m.linkOpenAutomation }),
      }),
    ],
  };
}

export interface StoredAutomationRow {
  id: string;
  name: string;
  definition: unknown;
}

/**
 * Check the given stored automations and open, update or close their problem.
 * `check` is the editor's validator over the live registries. A row whose
 * definition cannot even be parsed reports the parse issues the same way.
 * Idempotent: the problem store dedupes on the source event id, and a clear is
 * only sent for an automation that has an open problem.
 */
export async function reportDefinitionAttention({
  rows,
  check,
  handle,
  logger,
  now = () => new Date(),
}: {
  rows: readonly StoredAutomationRow[];
  check: (definition: unknown) => Promise<DefinitionIssue[]>;
  handle: BrokenHandle;
  logger: Pick<Logger, "warn">;
  now?: () => Date;
}): Promise<{ checked: number; broken: number; cleared: number }> {
  const open = await handle.findActiveMany(rows.map((row) => ({ automationId: row.id })));
  let broken = 0;
  let cleared = 0;
  for (const row of rows) {
    try {
      const reasons = attentionReasons({ issues: await check(row.definition) });
      const key = { automationId: row.id };
      const observedAt = now();
      if (reasons.length > 0) {
        broken += 1;
        await handle.report({
          condition: "bad",
          key,
          severity: "warning",
          title: `Automation needs attention: ${row.name}`,
          summary: reasonsToSummary({ reasons }),
          evidence: { automationName: row.name, reasons },
          observedAt,
          sourceEventId: `definition:${row.id}:${reasons.join("|")}`,
          story: buildStory({ automationId: row.id, automationName: row.name, reasons }),
        });
      } else if (open.has(handle.dedupeKeyOf({ key }))) {
        cleared += 1;
        await handle.report({
          condition: "clear",
          key,
          title: `Automation needs attention: ${row.name}`,
          evidence: { automationName: row.name, reasons: [] },
          observedAt,
          sourceEventId: `definition:${row.id}:ok:${observedAt.getTime()}`,
        });
      }
    } catch (error) {
      // One unreadable automation never stops the others, or the boot.
      logger.warn(
        `could not check automation ${row.id} (${row.name}): ${extractErrorMessage(error)}`,
      );
    }
  }
  return { checked: rows.length, broken, cleared };
}

/** The open "needs attention" reasons of many automations, one query. */
export async function loadAttention({
  ids,
  handle,
}: {
  ids: readonly string[];
  handle: Pick<BrokenHandle, "findActiveMany" | "dedupeKeyOf">;
}): Promise<Map<string, { reasons: string[] }>> {
  if (ids.length === 0) return new Map();
  const open = await handle.findActiveMany(ids.map((automationId) => ({ automationId })));
  const result = new Map<string, { reasons: string[] }>();
  for (const id of ids) {
    const problem = open.get(handle.dedupeKeyOf({ key: { automationId: id } }));
    if (!problem) continue;
    const reasons = summaryToReasons({ summary: problem.summary });
    if (reasons.length > 0) result.set(id, { reasons });
  }
  return result;
}

