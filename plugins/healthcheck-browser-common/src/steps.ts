import { z } from "zod";

import { targetSchema } from "./locator";

/**
 * Versioned browser-check step model.
 *
 * Steps are a discriminated union on `type`. The saved config is plain JSON
 * validated by these schemas, so GitOps/YAML, AI tools and the REST API all
 * work without the editor UI. The editor kind `browserSteps` (see
 * {@link BROWSER_STEPS_EDITOR_KIND}) tells the frontend to render the step
 * editor instead of the generic form.
 */

/** Current config version (`version` field of {@link browserStepsConfigSchema}). */
export const BROWSER_STEPS_VERSION = 1;

/** Value of the `x-editor-kind` schema hint that selects the browser step editor. */
export const BROWSER_STEPS_EDITOR_KIND = "browserSteps";

/**
 * Secret template (`${{ secrets.NAME }}`). Mirrors `SECRET_TEMPLATE_REGEX` from
 * `@checkstack/secrets-common`; duplicated here to keep this package a leaf with
 * no RPC dependencies. Not global, so `.test()` is stateless.
 */
export const SECRET_REFERENCE_REGEX =
  /\$\{\{\s*secrets\.[a-zA-Z0-9_-]+\s*\}\}/;

/** Whether `value` contains a `${{ secrets.NAME }}` reference. */
export function containsSecretReference({ value }: { value: string }): boolean {
  return SECRET_REFERENCE_REGEX.test(value);
}

/** Matches `${{ steps.<id>.<variable> }}` (global; reset `lastIndex` or use matchAll). */
export const STEP_REFERENCE_REGEX =
  /\$\{\{\s*steps\.([a-z][a-z0-9_]*)\.([A-Za-z0-9_]+)\s*\}\}/g;

/** Step ids are user-set stable slugs (they key history and charts). */
export const STEP_ID_REGEX = /^[a-z][a-z0-9_]{0,47}$/;

const stepId = z
  .string()
  .regex(
    STEP_ID_REGEX,
    "Step id must be a lowercase slug: start with a letter, then letters, digits or underscores (max 48)",
  );

const stepBase = {
  /** Stable slug, unique within the check. Referenced as `${{ steps.<id>.<var> }}`. */
  id: stepId,
  /** Optional display name shown instead of the generated sentence. */
  name: z.string().min(1).max(120).optional(),
  /** Per-step timeout in milliseconds. */
  timeoutMs: z.number().int().min(100).max(300_000).optional(),
  /** Retries of this step before it fails (0-3). */
  retries: z.number().int().min(0).max(3).optional(),
};

// ---------------------------------------------------------------------------
// Expected values for `check` steps
// ---------------------------------------------------------------------------

/** A regular expression written as source + flags (never evaluated here beyond compile validation). */
export const regexValueSchema = z
  .object({
    regex: z.string().min(1).max(500),
    flags: z
      .string()
      .max(8)
      .regex(/^[dgimsuvy]*$/, "Unsupported regular expression flags")
      .optional(),
  })
  .strict()
  .refine(
    ({ regex, flags }) => {
      try {
        new RegExp(regex, flags);
        return true;
      } catch {
        return false;
      }
    },
    { message: "Invalid regular expression" },
  );
export type RegexValue = z.infer<typeof regexValueSchema>;

/** `string` = Playwright string match, `{ regex }` = pattern match, number = element count. */
export const expectedValueSchema = z.union([
  z.string().max(2000),
  z.number().int().min(0).max(1_000_000),
  regexValueSchema,
]);
export type ExpectedValue = z.infer<typeof expectedValueSchema>;

/** Matchers that assert on an element (need a target). */
export const ELEMENT_MATCHERS = [
  "toBeVisible",
  "toBeHidden",
  "toHaveText",
  "toContainText",
  "toHaveValue",
  "toHaveCount",
  "toBeEnabled",
  "toBeDisabled",
  "toBeChecked",
] as const;
/** Matchers that assert on the page (no target). */
export const PAGE_MATCHERS = ["toHaveURL", "toHaveTitle"] as const;
export const ALL_MATCHERS = [...ELEMENT_MATCHERS, ...PAGE_MATCHERS] as const;

export type ElementMatcher = (typeof ELEMENT_MATCHERS)[number];
export type PageMatcher = (typeof PAGE_MATCHERS)[number];
export type Matcher = (typeof ALL_MATCHERS)[number];

/** What `expected` must be for each matcher. */
export const MATCHER_EXPECTS: Record<
  Matcher,
  "none" | "text" | "count" | "textOrRegex"
> = {
  toBeVisible: "none",
  toBeHidden: "none",
  toBeEnabled: "none",
  toBeDisabled: "none",
  toBeChecked: "none",
  toHaveText: "textOrRegex",
  toContainText: "textOrRegex",
  toHaveValue: "textOrRegex",
  toHaveCount: "count",
  toHaveURL: "textOrRegex",
  toHaveTitle: "textOrRegex",
};

export function isPageMatcher(matcher: Matcher): matcher is PageMatcher {
  return (PAGE_MATCHERS as readonly string[]).includes(matcher);
}

// ---------------------------------------------------------------------------
// Step schemas
// ---------------------------------------------------------------------------

export const gotoStepSchema = z
  .object({
    ...stepBase,
    type: z.literal("goto"),
    url: z.string().min(1).max(2000),
    waitUntil: z.enum(["load", "domcontentloaded", "commit"]).optional(),
  })
  .strict();

export const clickStepSchema = z
  .object({
    ...stepBase,
    type: z.literal("click"),
    target: targetSchema,
    button: z.enum(["left", "right", "middle"]).optional(),
  })
  .strict();

export const dblclickStepSchema = z
  .object({ ...stepBase, type: z.literal("dblclick"), target: targetSchema })
  .strict();

export const fillStepSchema = z
  .object({
    ...stepBase,
    type: z.literal("fill"),
    target: targetSchema,
    /** Text to type. Supports `${{ secrets.NAME }}` and `${{ steps.<id>.<var> }}`. */
    value: z.string().max(5000),
    /**
     * The field holds a credential (password, token). A sensitive value MUST be
     * a `${{ secrets.NAME }}` reference, never a literal; the runner also masks
     * the element in screenshots.
     */
    sensitive: z.boolean().optional(),
  })
  .strict()
  .refine((s) => !s.sensitive || containsSecretReference({ value: s.value }), {
    path: ["value"],
    message:
      "Sensitive fields (passwords, tokens) must use a secret reference like ${{ secrets.NAME }}, not a literal value",
  });

export const selectStepSchema = z
  .object({
    ...stepBase,
    type: z.literal("select"),
    target: targetSchema,
    value: z.string().max(2000),
    by: z.enum(["value", "label", "index"]).optional(),
  })
  .strict();

export const setCheckedStepSchema = z
  .object({
    ...stepBase,
    type: z.literal("setChecked"),
    target: targetSchema,
    checked: z.boolean(),
  })
  .strict();

export const pressStepSchema = z
  .object({
    ...stepBase,
    type: z.literal("press"),
    /** Page-level key press when omitted. */
    target: targetSchema.optional(),
    /** Playwright key name, e.g. `Enter`, `Tab`, `Control+A`. */
    key: z.string().min(1).max(64),
  })
  .strict();

export const hoverStepSchema = z
  .object({ ...stepBase, type: z.literal("hover"), target: targetSchema })
  .strict();

export const waitForStepSchema = z
  .object({
    ...stepBase,
    type: z.literal("waitFor"),
    target: targetSchema,
    state: z.enum(["visible", "hidden", "attached", "detached"]),
  })
  .strict();

/**
 * Assertion step ("Check"). Equivalent to a Playwright
 * `expect(page.getByRole(...)).toBeVisible()` line; see `expect-syntax.ts`.
 */
export const checkStepSchema = z
  .object({
    ...stepBase,
    type: z.literal("check"),
    /** Element under test; omitted for page matchers (`toHaveURL`, `toHaveTitle`). */
    target: targetSchema.optional(),
    matcher: z.enum(ALL_MATCHERS),
    expected: expectedValueSchema.optional(),
    /** Negate the matcher (`expect(...).not.toBeVisible()`). */
    not: z.boolean().optional(),
  })
  .strict()
  .superRefine((step, ctx) => {
    const pageMatcher = isPageMatcher(step.matcher);
    if (pageMatcher && step.target !== undefined) {
      ctx.addIssue({
        code: "custom",
        path: ["target"],
        message: `${step.matcher} checks the page and takes no element target`,
      });
    }
    if (!pageMatcher && step.target === undefined) {
      ctx.addIssue({
        code: "custom",
        path: ["target"],
        message: `${step.matcher} needs an element target`,
      });
    }
    const expects = MATCHER_EXPECTS[step.matcher];
    if (expects === "none") {
      if (step.expected !== undefined) {
        ctx.addIssue({
          code: "custom",
          path: ["expected"],
          message: `${step.matcher} takes no expected value`,
        });
      }
    } else if (step.expected === undefined) {
      ctx.addIssue({
        code: "custom",
        path: ["expected"],
        message: `${step.matcher} needs an expected value`,
      });
    } else if (expects === "count" && typeof step.expected !== "number") {
      ctx.addIssue({
        code: "custom",
        path: ["expected"],
        message: "toHaveCount needs a number",
      });
    } else if (expects === "textOrRegex" && typeof step.expected === "number") {
      ctx.addIssue({
        code: "custom",
        path: ["expected"],
        message: `${step.matcher} needs a string or a regular expression`,
      });
    }
  });

export const EXTRACT_SOURCES = [
  "text",
  "value",
  "attribute",
  "count",
  "url",
  "title",
] as const;

export const extractStepSchema = z
  .object({
    ...stepBase,
    type: z.literal("extract"),
    /** Not used for `url` / `title`. */
    target: targetSchema.optional(),
    from: z.enum(EXTRACT_SOURCES),
    /** Attribute name when `from` is `attribute`. */
    attribute: z.string().min(1).max(100).optional(),
    /** Variable name; later steps read it as `${{ steps.<id>.<variable> }}`. Default `value`. */
    variable: z
      .string()
      .regex(/^[A-Za-z0-9_]{1,40}$/)
      .optional(),
  })
  .strict()
  .superRefine((step, ctx) => {
    const pageSource = step.from === "url" || step.from === "title";
    if (pageSource && step.target !== undefined) {
      ctx.addIssue({
        code: "custom",
        path: ["target"],
        message: `Extracting the ${step.from} takes no element target`,
      });
    }
    if (!pageSource && step.target === undefined) {
      ctx.addIssue({
        code: "custom",
        path: ["target"],
        message: `Extracting ${step.from} needs an element target`,
      });
    }
    if (step.from === "attribute" && step.attribute === undefined) {
      ctx.addIssue({
        code: "custom",
        path: ["attribute"],
        message: "Extracting an attribute needs the attribute name",
      });
    }
  });

export const screenshotStepSchema = z
  .object({
    ...stepBase,
    type: z.literal("screenshot"),
    /** Element screenshot when set; otherwise the viewport. */
    target: targetSchema.optional(),
    fullPage: z.boolean().optional(),
  })
  .strict();

export const scriptStepSchema = z
  .object({
    ...stepBase,
    type: z.literal("script"),
    /**
     * Async function body with Playwright `page` and `expect` in scope. A
     * returned value is available as `${{ steps.<id>.result }}`.
     */
    code: z
      .string()
      .min(1)
      .max(20_000)
      .meta({ "x-editor-types": ["javascript"] }),
  })
  .strict();

export const browserStepSchema = z.discriminatedUnion("type", [
  gotoStepSchema,
  clickStepSchema,
  dblclickStepSchema,
  fillStepSchema,
  selectStepSchema,
  setCheckedStepSchema,
  pressStepSchema,
  hoverStepSchema,
  waitForStepSchema,
  checkStepSchema,
  extractStepSchema,
  screenshotStepSchema,
  scriptStepSchema,
]);

export type BrowserStep = z.infer<typeof browserStepSchema>;
export type BrowserStepType = BrowserStep["type"];
export type StepOfType<T extends BrowserStepType> = Extract<
  BrowserStep,
  { type: T }
>;

export const BROWSER_STEP_TYPES = [
  "goto",
  "click",
  "dblclick",
  "fill",
  "select",
  "setChecked",
  "press",
  "hover",
  "waitFor",
  "check",
  "extract",
  "screenshot",
  "script",
] as const satisfies readonly BrowserStepType[];

// ---------------------------------------------------------------------------
// Cross-step validation
// ---------------------------------------------------------------------------

export interface StepIssue {
  /** Index into the steps array. */
  stepIndex: number;
  /** Path inside the step (e.g. `["value"]`). */
  path: (string | number)[];
  message: string;
}

function collectStrings({
  value,
  path,
  visit,
}: {
  value: unknown;
  path: (string | number)[];
  visit: (args: { text: string; path: (string | number)[] }) => void;
}): void {
  if (typeof value === "string") {
    visit({ text: value, path });
  } else if (Array.isArray(value)) {
    for (const [index, item] of value.entries()) {
      collectStrings({ value: item, path: [...path, index], visit });
    }
  } else if (value !== null && typeof value === "object") {
    for (const [key, item] of Object.entries(value)) {
      collectStrings({ value: item, path: [...path, key], visit });
    }
  }
}

/**
 * Outputs a step contributes to later `${{ steps.<id>.<variable> }}` references.
 * A script's returned value is exposed as `result`.
 */
export function stepOutputs({ step }: { step: BrowserStep }): string[] {
  if (step.type === "extract") return [step.variable ?? "value"];
  if (step.type === "script") return ["result"];
  return [];
}

/**
 * Cross-step checks: unique ids and `${{ steps.<id>.<var> }}` references that
 * point at an EARLIER step (and, where the output set is known, an existing
 * variable). Pure; used by the config schema and by the editor for live hints.
 */
export function validateStepReferences({
  steps,
}: {
  steps: readonly BrowserStep[];
}): StepIssue[] {
  const issues: StepIssue[] = [];
  const seen = new Map<string, BrowserStep>();
  for (const [stepIndex, step] of steps.entries()) {
    if (seen.has(step.id)) {
      issues.push({
        stepIndex,
        path: ["id"],
        message: `Duplicate step id "${step.id}"`,
      });
    }
    collectStrings({
      value: step,
      path: [],
      visit: ({ text, path }) => {
        for (const match of text.matchAll(STEP_REFERENCE_REGEX)) {
          const [, referencedId, variable] = match;
          const referenced = seen.get(referencedId);
          if (!referenced) {
            issues.push({
              stepIndex,
              path,
              message: `References step "${referencedId}", which does not run before this step`,
            });
          } else if (
            referenced.type === "extract" &&
            !stepOutputs({ step: referenced }).includes(variable)
          ) {
            issues.push({
              stepIndex,
              path,
              message: `Step "${referencedId}" does not produce "${variable}"`,
            });
          }
        }
      },
    });
    if (!seen.has(step.id)) seen.set(step.id, step);
  }
  return issues;
}

/** The steps list. Carries the `browserSteps` editor kind for the frontend and docs. */
export const browserStepsSchema = z
  .array(browserStepSchema)
  .min(1)
  .max(100)
  .superRefine((steps, ctx) => {
    for (const issue of validateStepReferences({ steps })) {
      ctx.addIssue({
        code: "custom",
        path: [issue.stepIndex, ...issue.path],
        message: issue.message,
      });
    }
  })
  .meta({
    "x-editor-kind": BROWSER_STEPS_EDITOR_KIND,
    description:
      "Ordered browser steps (goto, click, fill, check, extract, script, ...).",
  });

/** Versioned steps config: what a collector stores. */
export const browserStepsConfigSchema = z
  .object({
    version: z.literal(BROWSER_STEPS_VERSION).default(BROWSER_STEPS_VERSION),
    steps: browserStepsSchema,
  })
  .strict();

export type BrowserStepsConfig = z.infer<typeof browserStepsConfigSchema>;

/**
 * JSON Schema (draft 2020-12) for GitOps manifests and AI tools. Non-recursive
 * (locators nest only one level) and carries `x-editor-kind: "browserSteps"`.
 */
export function browserStepsJsonSchema(): Record<string, unknown> {
  return z.toJSONSchema(browserStepsConfigSchema, { io: "input" });
}
