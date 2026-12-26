import { z } from "zod";

/**
 * Engine-neutral element locator.
 *
 * A locator names ONE way of finding an element (role + accessible name, a
 * label, visible text, a test id, a placeholder, a CSS selector or an XPath),
 * plus optional narrowing (`nth`, `hasText`). The runtime maps it to Playwright
 * `getByRole` / `getByLabel` / ... calls; nothing here depends on Playwright.
 *
 * A step target is a locator plus an ordered `fallbacks[]` of further locators
 * tried when the primary does not match (recorded selector candidates keep the
 * check alive across small UI changes; fallback use is reported as a metric).
 */

/** The strategies that find an element (exactly one is normally set). */
export const LOCATOR_STRATEGIES = [
  "role",
  "label",
  "testId",
  "text",
  "placeholder",
  "css",
  "xpath",
] as const;
export type LocatorStrategy = (typeof LOCATOR_STRATEGIES)[number];

/** Priority used when ranking recorded candidates (lower = more robust). */
export const LOCATOR_STRATEGY_PRIORITY: Record<LocatorStrategy, number> = {
  role: 0,
  label: 1,
  testId: 2,
  placeholder: 3,
  text: 4,
  css: 5,
  xpath: 6,
};

const locatorShape = {
  /** ARIA role (`button`, `link`, `textbox`, ...). Pair with `name`. */
  role: z.string().min(1).max(64).optional().describe("ARIA role of the element, such as button, link or textbox. Pair it with name."),
  /** Accessible name for `role`. */
  name: z.string().max(500).optional().describe("Accessible name of the element, used with role."),
  /** Match `name` / `label` / `text` / `placeholder` exactly (default: substring, case-insensitive). */
  exact: z.boolean().optional().describe("Match the name, label, text or placeholder exactly instead of as a case-insensitive substring."),
  /** Form control label text. */
  label: z.string().min(1).max(500).optional().describe("Label text of a form control."),
  /** Visible text. */
  text: z.string().min(1).max(500).optional().describe("Visible text of the element."),
  /** `data-testid` value. */
  testId: z.string().min(1).max(200).optional().describe("Value of the data-testid attribute."),
  /** Input placeholder text. */
  placeholder: z.string().min(1).max(500).optional().describe("Placeholder text of an input."),
  /** CSS selector (advanced). */
  css: z.string().min(1).max(1000).optional().describe("CSS selector (advanced; prefer role, label or test id)."),
  /** XPath expression (advanced). */
  xpath: z.string().min(1).max(1000).optional().describe("XPath expression (advanced; prefer role, label or test id)."),
  /** Pick the nth match (0-based); `-1` is the last match. */
  nth: z.number().int().min(-1).max(1000).optional().describe("Pick the nth match, counted from 0. -1 is the last match."),
  /** Narrow to elements containing this text. */
  hasText: z.string().min(1).max(500).optional().describe("Narrow the match to elements that contain this text."),
};

type StrategyFields = {
  [K in LocatorStrategy]?: string;
};

/** Which locator strategies are set on `locator`, in priority order. */
export function locatorStrategies({
  locator,
}: {
  locator: StrategyFields;
}): LocatorStrategy[] {
  return LOCATOR_STRATEGIES.filter((s) => locator[s] !== undefined).toSorted(
    (a, b) => LOCATOR_STRATEGY_PRIORITY[a] - LOCATOR_STRATEGY_PRIORITY[b],
  );
}

const HAS_STRATEGY_MESSAGE =
  "Set at least one of role, label, text, testId, placeholder, css, xpath";

function hasStrategy(locator: StrategyFields): boolean {
  return locatorStrategies({ locator }).length > 0;
}

/** A single locator (no fallbacks). */
export const locatorSchema = z
  .object(locatorShape)
  .strict()
  .refine((l) => hasStrategy(l), { message: HAS_STRATEGY_MESSAGE });

export type Locator = z.infer<typeof locatorSchema>;

/** A step target: a locator plus ordered fallbacks (never nested further, so no recursion in JSON Schema). */
export const targetSchema = z
  .object({
    ...locatorShape,
    /** Further locators tried in order when the primary does not match. */
    fallbacks: z
      .array(locatorSchema)
      .max(8)
      .optional()
      .describe("Further locators tried in order when the primary one matches nothing."),
  })
  .strict()
  .refine((l) => hasStrategy(l), { message: HAS_STRATEGY_MESSAGE });

export type Target = z.infer<typeof targetSchema>;

/** Strips `fallbacks`, leaving the primary locator. */
export function primaryLocator({ target }: { target: Target }): Locator {
  const { fallbacks: _fallbacks, ...primary } = target;
  return primary;
}

/** Stable key identifying a locator's content (used for de-duplication). */
export function locatorKey({ locator }: { locator: Locator }): string {
  const entries = Object.entries(locator)
    .filter(([key, value]) => key !== "fallbacks" && value !== undefined)
    .toSorted(([a], [b]) => a.localeCompare(b));
  return JSON.stringify(entries);
}

function quote(value: string): string {
  return `'${value}'`;
}

/** Short human description of a locator, e.g. `button 'Sign in'`. */
export function describeLocator({ locator }: { locator: Locator }): string {
  let base: string;
  if (locator.role !== undefined) {
    base =
      locator.name === undefined
        ? locator.role
        : `${locator.role} ${quote(locator.name)}`;
  } else if (locator.label !== undefined) {
    base = `field labeled ${quote(locator.label)}`;
  } else if (locator.testId !== undefined) {
    base = `element with test id ${quote(locator.testId)}`;
  } else if (locator.placeholder !== undefined) {
    base = `field with placeholder ${quote(locator.placeholder)}`;
  } else if (locator.text !== undefined) {
    base = `text ${quote(locator.text)}`;
  } else if (locator.css !== undefined) {
    base = `element matching ${quote(locator.css)}`;
  } else if (locator.xpath === undefined) {
    base = "element";
  } else {
    base = `element at ${quote(locator.xpath)}`;
  }
  if (locator.hasText !== undefined) {
    base += ` containing ${quote(locator.hasText)}`;
  }
  if (locator.nth !== undefined) {
    base +=
      locator.nth === -1
        ? " (last match)"
        : locator.nth === 0
          ? " (first match)"
          : ` (match ${locator.nth + 1})`;
  }
  return base;
}

/** Describes a step target (the primary locator). */
export function describeTarget({ target }: { target: Target }): string {
  return describeLocator({ locator: primaryLocator({ target }) });
}
