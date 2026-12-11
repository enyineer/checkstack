/**
 * The check types the editor offers (pure): the featured type chips and the
 * full "More types" catalog, both built from what the strategies declare
 * (`templates`). See `type-choices.logic.test.ts`.
 */
import {
  STRATEGY_CATEGORY_META,
  type HealthCheckStrategyDto,
  type StrategyCategory,
} from "@checkstack/healthcheck-common";

export interface TypeChoice {
  /** Stable key: `<strategyId>` or `<strategyId>:<templateId>`. */
  key: string;
  strategyId: string;
  templateId?: string;
  label: string;
  description?: string;
  icon?: string;
  category: StrategyCategory;
  /** Position among the chips; absent = only under "More types". */
  featured?: number;
}

/**
 * Every type choice: one per strategy template, or one for the strategy
 * itself when it declares no templates.
 */
export function typeChoices({
  strategies,
}: {
  strategies: ReadonlyArray<HealthCheckStrategyDto>;
}): TypeChoice[] {
  return strategies.flatMap((strategy): TypeChoice[] => {
    const templates = strategy.templates ?? [];
    if (templates.length === 0) {
      return [
        {
          key: strategy.id,
          strategyId: strategy.id,
          label: strategy.displayName,
          ...(strategy.description ? { description: strategy.description } : {}),
          ...(strategy.icon ? { icon: strategy.icon } : {}),
          category: strategy.category,
        },
      ];
    }
    return templates.map((template) => ({
      key: `${strategy.id}:${template.id}`,
      strategyId: strategy.id,
      templateId: template.id,
      label: template.label,
      ...((template.description ?? strategy.description) ? { description: template.description ?? strategy.description } : {}),
      ...((template.icon ?? strategy.icon) ? { icon: template.icon ?? strategy.icon } : {}),
      category: strategy.category,
      ...(template.featured === undefined ? {} : { featured: template.featured }),
    }));
  });
}

/** The featured chips, ordered by `featured` then label. */
export function featuredChoices(choices: ReadonlyArray<TypeChoice>): TypeChoice[] {
  return choices
    .filter((choice) => choice.featured !== undefined)
    .toSorted((a, b) => (a.featured ?? 0) - (b.featured ?? 0) || a.label.localeCompare(b.label));
}

/** The "More types" catalog: filtered by a search, grouped by category in category order. */
export function groupedChoices({
  choices,
  query,
}: {
  choices: ReadonlyArray<TypeChoice>;
  query: string;
}): Array<{ category: StrategyCategory; label: string; choices: TypeChoice[] }> {
  const needle = query.trim().toLowerCase();
  const matching = choices.filter(
    (choice) =>
      !needle ||
      choice.label.toLowerCase().includes(needle) ||
      (choice.description ?? "").toLowerCase().includes(needle) ||
      choice.strategyId.toLowerCase().includes(needle),
  );
  const groups = new Map<StrategyCategory, TypeChoice[]>();
  for (const choice of matching) {
    groups.set(choice.category, [...(groups.get(choice.category) ?? []), choice]);
  }
  return [...groups.entries()]
    .toSorted(
      ([a], [b]) => (STRATEGY_CATEGORY_META[a]?.sortOrder ?? 99) - (STRATEGY_CATEGORY_META[b]?.sortOrder ?? 99),
    )
    .map(([category, list]) => ({
      category,
      label: STRATEGY_CATEGORY_META[category]?.label ?? category,
      choices: list.toSorted((a, b) => a.label.localeCompare(b.label)),
    }));
}

/**
 * Roving focus in the type chips (a radio group): the arrow keys move to
 * the previous / next chip (wrapping), Home / End to the first / last.
 * `undefined` for any other key. Moving does not pick: picking a type
 * reshapes the draft, so it stays an explicit Space / Enter / click.
 */
export function rovingChipIndex({
  key,
  current,
  count,
}: {
  key: string;
  current: number;
  count: number;
}): number | undefined {
  if (count === 0) return undefined;
  switch (key) {
    case "ArrowRight":
    case "ArrowDown": {
      return (current + 1) % count;
    }
    case "ArrowLeft":
    case "ArrowUp": {
      return (current - 1 + count) % count;
    }
    case "Home": {
      return 0;
    }
    case "End": {
      return count - 1;
    }
    default: {
      return undefined;
    }
  }
}
