import {
  locatorKey,
  locatorStrategies,
  primaryLocator,
  type Locator,
  type LocatorStrategy,
  type Target,
} from "@checkstack/healthcheck-browser-common";

/**
 * Pure editing rules of the element target form. A locator finds an element by
 * ONE strategy (the form's "Find by"), plus optional narrowing (`nth`,
 * `hasText`, `exact`). Switching the strategy keeps the narrowing and carries
 * the typed text over, so changing "Find by" never loses what the user wrote.
 */

export const FIND_BY_OPTIONS: ReadonlyArray<{
  value: LocatorStrategy;
  label: string;
  advanced?: boolean;
}> = [
  { value: "role", label: "Role and name" },
  { value: "label", label: "Label" },
  { value: "text", label: "Text" },
  { value: "testId", label: "Test ID" },
  { value: "placeholder", label: "Placeholder" },
  { value: "css", label: "CSS selector", advanced: true },
  { value: "xpath", label: "XPath", advanced: true },
];

/** Roles the dropdown offers first; any ARIA role can be typed. */
export const COMMON_ROLES = [
  "button",
  "link",
  "textbox",
  "checkbox",
  "radio",
  "combobox",
  "heading",
  "listitem",
  "menuitem",
  "tab",
  "dialog",
  "img",
  "row",
  "cell",
  "switch",
  "searchbox",
  "option",
  "alert",
] as const;

/** Strategies whose match can be made exact. */
const EXACTABLE: ReadonlySet<LocatorStrategy> = new Set(["role", "label", "text", "placeholder"]);

export function supportsExact({ strategy }: { strategy: LocatorStrategy }): boolean {
  return EXACTABLE.has(strategy);
}

/** The strategy a locator is written with (the most robust one that is set). */
export function activeStrategy({ locator }: { locator: Locator }): LocatorStrategy {
  return locatorStrategies({ locator })[0] ?? "role";
}

/** The text the locator's strategy holds (the role's accessible name for `role`). */
export function strategyValue({
  locator,
  strategy,
}: {
  locator: Locator;
  strategy: LocatorStrategy;
}): string {
  if (strategy === "role") return locator.name ?? "";
  return locator[strategy] ?? "";
}

const STRATEGY_KEYS: readonly (keyof Locator)[] = [
  "role",
  "name",
  "label",
  "text",
  "testId",
  "placeholder",
  "css",
  "xpath",
];

function withoutStrategies({ locator }: { locator: Locator }): Locator {
  const next: Locator = { ...locator };
  for (const key of STRATEGY_KEYS) delete next[key];
  return next;
}

/**
 * Change "Find by". The typed text moves to the new strategy; narrowing stays.
 * Switching to role keeps the typed text as the accessible name and starts with
 * `button` when no role was chosen yet.
 */
export function switchStrategy({
  locator,
  to,
}: {
  locator: Locator;
  to: LocatorStrategy;
}): Locator {
  const from = activeStrategy({ locator });
  if (from === to) return locator;
  const text = strategyValue({ locator, strategy: from });
  const base = withoutStrategies({ locator });
  if (!supportsExact({ strategy: to })) delete base.exact;
  if (to === "role") {
    return { ...base, role: locator.role ?? "button", ...(text ? { name: text } : {}) };
  }
  // An empty value stays: it keeps the strategy chosen and fails validation
  // until the user types something.
  return { ...base, [to]: text };
}

/** Set the text of the active strategy. */
export function setStrategyValue({
  locator,
  strategy,
  value,
}: {
  locator: Locator;
  strategy: LocatorStrategy;
  value: string;
}): Locator {
  const next: Locator = { ...locator };
  if (strategy === "role") {
    if (value.length === 0) delete next.name;
    else next.name = value;
    return next;
  }
  next[strategy] = value;
  return next;
}

/** Set or clear an optional narrowing / flag field. */
export function setNarrowing({
  locator,
  field,
  value,
}: {
  locator: Locator;
  field: "nth" | "hasText" | "exact";
  value: number | string | boolean | undefined;
}): Locator {
  const next: Locator = { ...locator };
  if (value === undefined || value === "" || value === false) {
    delete next[field];
    return next;
  }
  if (field === "nth" && typeof value === "number") next.nth = value;
  else if (field === "hasText" && typeof value === "string") next.hasText = value;
  else if (field === "exact" && value === true) next.exact = true;
  return next;
}

/** The target as `{ primary, fallbacks }`. */
export function splitTarget({ target }: { target: Target }): {
  primary: Locator;
  fallbacks: Locator[];
} {
  return { primary: primaryLocator({ target }), fallbacks: [...(target.fallbacks ?? [])] };
}

/** Rebuild a target from its primary locator and fallback chain. */
export function joinTarget({
  primary,
  fallbacks,
}: {
  primary: Locator;
  fallbacks: readonly Locator[];
}): Target {
  return fallbacks.length > 0 ? { ...primary, fallbacks: [...fallbacks] } : { ...primary };
}

/** Move a fallback up (-1) or down (+1) in the chain. */
export function moveFallback({
  fallbacks,
  index,
  direction,
}: {
  fallbacks: readonly Locator[];
  index: number;
  direction: -1 | 1;
}): Locator[] {
  const to = index + direction;
  if (to < 0 || to >= fallbacks.length || index < 0 || index >= fallbacks.length) {
    return [...fallbacks];
  }
  const next = [...fallbacks];
  const [moved] = next.splice(index, 1);
  next.splice(to, 0, moved as Locator);
  return next;
}

/** Promote a fallback to the primary locator; the old primary becomes the first fallback. */
export function promoteFallback({
  target,
  index,
}: {
  target: Target;
  index: number;
}): Target {
  const { primary, fallbacks } = splitTarget({ target });
  const chosen = fallbacks[index];
  if (!chosen) return target;
  const rest = fallbacks.filter((_, i) => i !== index);
  return joinTarget({ primary: chosen, fallbacks: [primary, ...rest] });
}

/** Append a fallback unless an identical locator is already in the chain. Max 8. */
export function addFallback({
  target,
  locator,
}: {
  target: Target;
  locator: Locator;
}): Target {
  const { primary, fallbacks } = splitTarget({ target });
  const known = new Set([primary, ...fallbacks].map((candidate) => locatorKey({ locator: candidate })));
  if (known.has(locatorKey({ locator })) || fallbacks.length >= 8) return target;
  return joinTarget({ primary, fallbacks: [...fallbacks, locator] });
}

/** Use `locator` as the new primary, keeping the existing fallbacks ("Use suggested target"). */
export function replacePrimary({
  target,
  locator,
}: {
  target: Target;
  locator: Locator;
}): Target {
  const { fallbacks } = splitTarget({ target });
  const without = fallbacks.filter((fallback) => locatorKey({ locator: fallback }) !== locatorKey({ locator }));
  return joinTarget({ primary: locator, fallbacks: without });
}
