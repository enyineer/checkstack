import { STATUS_WORD } from "@checkstack/common";
/**
 * Human labels for every fixed-choice `Select` in the automation editor, so a
 * picker never shows a raw stored value (`for_each`, `context_key`). Each map
 * is keyed by the schema's own value union, so a new value fails to compile
 * until it is labeled. Pure data (no React / `@checkstack/ui`) so it can be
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

/** A labeled option list, in the declared key order. */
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
  single: { label: "Skip the new event", description: "Nothing new starts until the run is done." },
  parallel: { label: "Run both", description: "Each event gets its own run right away." },
  queued: {
    label: "Wait, then run",
    description: "One run at a time. New events wait their turn, in order.",
  },
  restart: { label: "Stop the old run", description: "The run is canceled and starts again with the new event." },
};

export const CONCURRENCY_SCOPE_LABELS: Readonly<
  Record<AutomationDefinition["concurrency_scope"], SelectOptionLabel>
> = {
  automation: { label: "Any run of this automation", description: "One run at a time, whatever it is about." },
  context_key: { label: "A run about the same thing", description: "Runs about another system or incident do not count." },
};

/** `max_runs` only applies to these modes (see `AutomationDefinitionSchema.max_runs`). */
export function usesMaxRuns({ mode }: { mode: AutomationDefinition["mode"] }): boolean {
  return mode === "parallel";
}

/** The typed `max_runs`, within the bounds its schema allows. */
export function clampMaxRuns({ text }: { text: string }): number {
  return Math.min(1000, Math.max(1, Number(text)));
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
  fixed: { label: "A set time" },
  template: { label: "Work it out in the run" },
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
  every: { label: "Every time from then on", description: "One run for each event once the number is reached." },
  once: { label: "Once", description: "One run when the number is reached for the first time." },
};
