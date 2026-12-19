import { STATUS_WORD } from "@checkstack/common";
/**
 * Human labels for every fixed-choice `Select` in the automation editor, so a
 * picker never shows a raw stored value (`for_each`, `context_key`). Each map
 * is keyed by the schema's own value union, so a new value fails to compile
 * until it is labelled. Pure data (no React / `@checkstack/ui`) so it can be
 * unit-tested under bun.
 */
import type {
  AutomationDefinition,
  StateCondition,
  Window,
} from "@checkstack/automation-common";

export interface SelectOptionLabel {
  label: string;
  description?: string;
}

/** A labelled option list, in the declared key order. */
export function optionsOf<K extends string>(
  labels: Readonly<Record<K, SelectOptionLabel>>,
): Array<{ value: K } & SelectOptionLabel> {
  return (Object.entries(labels) as Array<[K, SelectOptionLabel]>).map(([value, label]) => ({
    value,
    ...label,
  }));
}

export const CONCURRENCY_MODE_LABELS: Readonly<
  Record<AutomationDefinition["mode"], SelectOptionLabel>
> = {
  single: { label: "Single", description: "Skip new events while a run is going" },
  parallel: { label: "Parallel", description: "Run every event at the same time" },
  queued: { label: "Queued", description: "Wait for the current run, then start" },
  restart: { label: "Restart", description: "Cancel the current run and start again" },
};

export const CONCURRENCY_SCOPE_LABELS: Readonly<
  Record<AutomationDefinition["concurrency_scope"], SelectOptionLabel>
> = {
  automation: { label: "Whole automation" },
  context_key: { label: "Per system or incident" },
};

/** `max_runs` only applies to these modes (see `AutomationDefinitionSchema.max_runs`). */
export function usesMaxRuns({ mode }: { mode: AutomationDefinition["mode"] }): boolean {
  return mode === "parallel" || mode === "queued";
}

export type RepeatModeKind = "count" | "for_each" | "while" | "until";

export const REPEAT_MODE_LABELS: Readonly<Record<RepeatModeKind, SelectOptionLabel>> = {
  count: { label: "A fixed number of times" },
  for_each: { label: "For each item in a list" },
  while: { label: "While a condition holds" },
  until: { label: "Until a condition holds" },
};

export type DelayMode = "fixed" | "template";

export const DELAY_MODE_LABELS: Readonly<Record<DelayMode, SelectOptionLabel>> = {
  fixed: { label: "Fixed duration" },
  template: { label: "Template" },
};

export type NumericOperator = "above" | "below" | "between";

/** How a numeric_state condition uses its `above` / `below` bounds. */
export const NUMERIC_OPERATOR_LABELS: Readonly<Record<NumericOperator, SelectOptionLabel>> = {
  above: { label: "Above (>)" },
  below: { label: "Below (<)" },
  between: { label: "Between" },
};

export const HEALTH_STATUS_LABELS: Readonly<
  Record<StateCondition["state"]["status"], SelectOptionLabel>
> = {
  // The glossary status words (`STATUS_WORD`), as on every status glyph.
  healthy: { label: STATUS_WORD.up },
  degraded: { label: STATUS_WORD.degraded },
  unhealthy: { label: STATUS_WORD.down },
};

export const WINDOW_REFIRE_LABELS: Readonly<Record<Window["refire"], SelectOptionLabel>> = {
  every: { label: "Every occurrence", description: "Fire on each event at or over the count" },
  once: { label: "Once", description: "Fire when the count is first reached" },
};
