import {
  explanationToString,
  type EventCheckResult,
  type ExplanationClause,
  type ExplanationItem,
  type ExplanationParts,
  type ExplanationText,
  type RunExplanation,
} from "@checkstack/automation-common";
import { formatInstant } from "./format-instant";

/**
 * An explanation while it is written: every text is one value that may hold
 * moments. The API answers with both forms: a string with the moments in UTC,
 * which any client can show, and the parts for a client that knows the
 * reader's time zone.
 */
export type ClauseDraft = Omit<ExplanationClause, "detail" | "detailParts"> & {
  detail?: ExplanationText;
};
export type ItemDraft = Omit<
  ExplanationItem,
  "title" | "titleParts" | "detail" | "detailParts" | "clauses"
> & { title: ExplanationText; detail?: ExplanationText; clauses?: ClauseDraft[] };

export type RunExplanationDraft = Omit<RunExplanation, "items"> & { items: ItemDraft[] };

type EventCheckTrigger = EventCheckResult["triggers"][number];
export type EventCheckTriggerDraft = Omit<EventCheckTrigger, "items"> & { items: ItemDraft[] };
export type EventCheckDraft = Omit<EventCheckResult, "triggers" | "conditions"> & {
  triggers: EventCheckTriggerDraft[];
  conditions: ItemDraft[];
};

const inUtc = (text: ExplanationText): string =>
  explanationToString({ text, formatTime: (date) => formatInstant({ date }) });

const partsOf = (text: ExplanationText | undefined): ExplanationParts | undefined =>
  typeof text === "string" ? undefined : text;

function finishDetail(detail: ExplanationText | undefined) {
  if (detail === undefined) return {};
  const detailParts = partsOf(detail);
  return { detail: inUtc(detail), ...(detailParts && { detailParts }) };
}

function finishClause({ detail, ...clause }: ClauseDraft): ExplanationClause {
  return { ...clause, ...finishDetail(detail) };
}

export function finishItem({ title, detail, clauses, ...item }: ItemDraft): ExplanationItem {
  const titleParts = partsOf(title);
  return {
    ...item,
    title: inUtc(title),
    ...(titleParts && { titleParts }),
    ...finishDetail(detail),
    ...(clauses && { clauses: clauses.map((clause) => finishClause(clause)) }),
  };
}

const finishItems = (items: readonly ItemDraft[]) => items.map((item) => finishItem(item));

export function finishRunExplanation(draft: RunExplanationDraft): RunExplanation {
  return { ...draft, items: finishItems(draft.items) };
}

export function finishEventCheck(draft: EventCheckDraft): EventCheckResult {
  return {
    ...draft,
    triggers: draft.triggers.map((trigger) => ({ ...trigger, items: finishItems(trigger.items) })),
    conditions: finishItems(draft.conditions),
  };
}
