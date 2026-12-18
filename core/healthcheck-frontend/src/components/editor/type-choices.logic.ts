/**
 * The check types the editor offers (pure): the featured type chips and the
 * full "More types" catalog, both built from what the strategies declare
 * (`templates`). See `type-choices.logic.test.ts`.
 */
import type { PluginIcon } from "@checkstack/common";
import type { HealthCheckStrategyDto } from "@checkstack/healthcheck-common";

export interface TypeChoice {
  /** Stable key: `<strategyId>` or `<strategyId>:<templateId>`. */
  key: string;
  strategyId: string;
  templateId?: string;
  label: string;
  description?: string;
  icon?: PluginIcon;
  /** Open category id (a well-known one or a plugin's own). */
  category: string;
  /** Resolved label of the category group, as the strategy declared it. */
  categoryLabel: string;
  /** Ascending sort position of the category group. */
  categoryOrder: number;
  /** Position among the chips; absent = only under "More types". */
  featured?: number;
}

/**
 * Every type choice: one per strategy template, or one for the strategy
 * itself when it declares no templates.
 */
export function typeChoices({
  strategies,
  keepStrategyId,
}: {
  strategies: ReadonlyArray<HealthCheckStrategyDto>;
  /**
   * A deprecated strategy is no longer offered for NEW checks; the one named
   * here (the strategy of the check being edited) stays selectable.
   */
  keepStrategyId?: string;
}): TypeChoice[] {
  const offered = strategies.filter(
    (strategy) =>
      strategy.deprecated === undefined || strategy.id === keepStrategyId,
  );
  return offered.flatMap((strategy): TypeChoice[] => {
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
          categoryLabel: strategy.categoryLabel,
          categoryOrder: strategy.categoryOrder,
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
      categoryLabel: strategy.categoryLabel,
      categoryOrder: strategy.categoryOrder,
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
}): Array<{ category: string; label: string; choices: TypeChoice[] }> {
  const needle = query.trim().toLowerCase();
  const matching = choices.filter(
    (choice) =>
      !needle ||
      choice.label.toLowerCase().includes(needle) ||
      (choice.description ?? "").toLowerCase().includes(needle) ||
      choice.strategyId.toLowerCase().includes(needle),
  );
  const groups = new Map<
    string,
    { label: string; order: number; choices: TypeChoice[] }
  >();
  for (const choice of matching) {
    const group = groups.get(choice.category) ?? {
      label: choice.categoryLabel,
      order: choice.categoryOrder,
      choices: [],
    };
    group.choices.push(choice);
    groups.set(choice.category, group);
  }
  return [...groups.entries()]
    .toSorted(
      ([idA, a], [idB, b]) =>
        a.order - b.order || a.label.localeCompare(b.label) || idA.localeCompare(idB),
    )
    .map(([category, group]) => ({
      category,
      label: group.label,
      choices: group.choices.toSorted((a, b) => a.label.localeCompare(b.label)),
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
