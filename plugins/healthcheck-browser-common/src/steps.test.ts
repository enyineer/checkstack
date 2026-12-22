import { describe, expect, it } from "bun:test";

import {
  BROWSER_STEPS_KIND_ID,
  BROWSER_STEP_TYPES,
  browserStepSchema,
  browserStepsConfigSchema,
  browserStepsJsonSchema,
  stepOutputs,
  validateStepReferences,
  type BrowserStep,
} from "./steps";
import { locatorSchema, targetSchema, describeLocator } from "./locator";

const validSteps: BrowserStep[] = [
  { id: "open", type: "goto", url: "https://example.com", waitUntil: "load" },
  { id: "go", type: "click", target: { role: "button", name: "Go" }, button: "left" },
  { id: "dbl", type: "dblclick", target: { css: ".row" } },
  {
    id: "email",
    type: "fill",
    target: { label: "Email" },
    value: "user@example.com",
  },
  {
    id: "password",
    type: "fill",
    target: { label: "Password" },
    value: "${{ env.APP_PASSWORD }}",
    sensitive: true,
  },
  { id: "pick", type: "select", target: { label: "Country" }, value: "DE", by: "value" },
  { id: "agree", type: "setChecked", target: { label: "Agree" }, checked: true },
  { id: "enter", type: "press", key: "Enter" },
  { id: "focused", type: "press", target: { label: "Email" }, key: "Tab" },
  { id: "menu", type: "hover", target: { text: "Menu" } },
  { id: "ready", type: "waitFor", target: { testId: "ready" }, state: "visible" },
  { id: "url_ok", type: "check", matcher: "toHaveURL", expected: { regex: "dash" } },
  {
    id: "btn_ok",
    type: "check",
    matcher: "toBeVisible",
    target: { role: "button" },
    not: true,
  },
  { id: "count_ok", type: "check", matcher: "toHaveCount", target: { css: "li" }, expected: 3 },
  {
    id: "order",
    type: "extract",
    target: { css: ".order-id" },
    from: "text",
    variable: "orderId",
  },
  { id: "page_url", type: "extract", from: "url" },
  { id: "shot", type: "screenshot", fullPage: true },
  { id: "shot_el", type: "screenshot", target: { css: "main" } },
  { id: "custom", type: "script", code: "return await page.title();" },
];

describe("browserStepSchema", () => {
  it("covers every declared step type", () => {
    const types = new Set(validSteps.map((s) => s.type));
    for (const type of BROWSER_STEP_TYPES) expect(types.has(type)).toBe(true);
  });

  for (const step of validSteps) {
    it(`accepts a ${step.type} step (${step.id})`, () => {
      expect(browserStepSchema.safeParse(step).success).toBe(true);
    });
  }

  it("rejects unknown types and extra properties", () => {
    expect(browserStepSchema.safeParse({ id: "a", type: "nope" }).success).toBe(false);
    expect(
      browserStepSchema.safeParse({
        id: "a",
        type: "goto",
        url: "https://x.test",
        extra: 1,
      }).success,
    ).toBe(false);
  });

  it("validates step ids as slugs", () => {
    for (const id of ["Bad", "1a", "a-b", "a b", "", "a".repeat(49)]) {
      expect(
        browserStepSchema.safeParse({ id, type: "goto", url: "https://x.test" })
          .success,
      ).toBe(false);
    }
  });

  it("bounds per-step timeout and retries", () => {
    const base = { id: "a", type: "goto", url: "https://x.test" };
    expect(browserStepSchema.safeParse({ ...base, timeoutMs: 50 }).success).toBe(false);
    expect(browserStepSchema.safeParse({ ...base, timeoutMs: 5000, retries: 3 }).success).toBe(true);
    expect(browserStepSchema.safeParse({ ...base, retries: 4 }).success).toBe(false);
  });

  it("refuses a literal value in a sensitive field", () => {
    const result = browserStepSchema.safeParse({
      id: "pw",
      type: "fill",
      target: { label: "Password" },
      value: "hunter2",
      sensitive: true,
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues[0].path).toEqual(["value"]);
      expect(result.error.issues[0].message).toContain("secret");
    }
  });

  it("accepts an env reference with or without spaces", () => {
    for (const value of ["${{env.A}}", "${{ env.my_pass }}", "pre-${{ env.X }}"]) {
      expect(
        browserStepSchema.safeParse({
          id: "pw",
          type: "fill",
          target: { label: "p" },
          value,
          sensitive: true,
        }).success,
      ).toBe(true);
    }
  });

  describe("check steps", () => {
    const issue = (step: Record<string, unknown>) => {
      const result = browserStepSchema.safeParse({ id: "c", type: "check", ...step });
      return result.success ? undefined : result.error.issues[0];
    };

    it("requires a target for element matchers and forbids one for page matchers", () => {
      expect(issue({ matcher: "toBeVisible" })?.path).toEqual(["target"]);
      expect(
        issue({ matcher: "toHaveURL", expected: "x", target: { css: "a" } })?.path,
      ).toEqual(["target"]);
    });

    it("requires expected exactly where the matcher takes one", () => {
      expect(issue({ matcher: "toHaveText", target: { css: "a" } })?.path).toEqual(["expected"]);
      expect(
        issue({ matcher: "toBeVisible", target: { css: "a" }, expected: "x" })?.path,
      ).toEqual(["expected"]);
      expect(
        issue({ matcher: "toHaveCount", target: { css: "a" }, expected: "3" })?.path,
      ).toEqual(["expected"]);
      expect(
        issue({ matcher: "toHaveURL", expected: 3 })?.path,
      ).toEqual(["expected"]);
    });

    it("rejects invalid regular expressions", () => {
      expect(issue({ matcher: "toHaveURL", expected: { regex: "(" } })).toBeDefined();
      expect(issue({ matcher: "toHaveURL", expected: { regex: "a", flags: "z" } })).toBeDefined();
    });
  });

  describe("extract steps", () => {
    it("needs a target except for url/title, and an attribute name", () => {
      expect(browserStepSchema.safeParse({ id: "e", type: "extract", from: "text" }).success).toBe(false);
      expect(
        browserStepSchema.safeParse({ id: "e", type: "extract", from: "url", target: { css: "a" } }).success,
      ).toBe(false);
      expect(
        browserStepSchema.safeParse({ id: "e", type: "extract", from: "attribute", target: { css: "a" } }).success,
      ).toBe(false);
      expect(
        browserStepSchema.safeParse({
          id: "e",
          type: "extract",
          from: "attribute",
          attribute: "href",
          target: { css: "a" },
        }).success,
      ).toBe(true);
    });
  });
});

describe("locators", () => {
  it("needs at least one strategy", () => {
    expect(locatorSchema.safeParse({}).success).toBe(false);
    expect(locatorSchema.safeParse({ nth: 1 }).success).toBe(false);
    expect(locatorSchema.safeParse({ name: "x" }).success).toBe(false);
    expect(locatorSchema.safeParse({ role: "button" }).success).toBe(true);
  });

  it("supports ordered fallbacks, one level deep only", () => {
    expect(
      targetSchema.safeParse({
        role: "button",
        name: "Go",
        fallbacks: [{ testId: "go" }, { css: "#go" }],
      }).success,
    ).toBe(true);
    expect(
      targetSchema.safeParse({
        role: "button",
        fallbacks: [{ css: "#go", fallbacks: [{ css: "x" }] }],
      }).success,
    ).toBe(false);
    expect(
      targetSchema.safeParse({
        css: "a",
        fallbacks: Array.from({ length: 9 }, () => ({ css: "b" })),
      }).success,
    ).toBe(false);
  });

  it("describes locators in plain words", () => {
    expect(describeLocator({ locator: { role: "button", name: "Sign in" } })).toBe("button 'Sign in'");
    expect(describeLocator({ locator: { label: "Email" } })).toBe("field labeled 'Email'");
    expect(describeLocator({ locator: { css: ".a", nth: 1, hasText: "x" } })).toBe(
      "element matching '.a' containing 'x' (match 2)",
    );
  });
});

describe("cross-step validation", () => {
  const goto = (id: string): BrowserStep => ({ id, type: "goto", url: "https://x.test" });

  it("rejects duplicate ids", () => {
    const issues = validateStepReferences({ steps: [goto("a"), goto("a")] });
    expect(issues).toEqual([
      { stepIndex: 1, path: ["id"], message: 'Duplicate step id "a"' },
    ]);
  });

  it("allows references to earlier steps and rejects later or unknown ones", () => {
    const extract: BrowserStep = {
      id: "order",
      type: "extract",
      target: { css: ".id" },
      from: "text",
      variable: "orderId",
    };
    const use = (reference: string): BrowserStep => ({
      id: "open",
      type: "goto",
      url: `https://x.test/${reference}`,
    });
    expect(
      validateStepReferences({
        steps: [extract, use("${{ steps.order.orderId }}")],
      }),
    ).toEqual([]);
    expect(
      validateStepReferences({
        steps: [use("${{ steps.order.orderId }}"), extract],
      }),
    ).toHaveLength(1);
    expect(
      validateStepReferences({
        steps: [extract, use("${{ steps.order.nope }}")],
      })[0].message,
    ).toContain("does not produce");
    expect(
      validateStepReferences({ steps: [use("${{ steps.ghost.x }}")] })[0].message,
    ).toContain("does not run before");
  });

  it("lists step outputs", () => {
    expect(stepOutputs({ step: { id: "e", type: "extract", from: "url" } })).toEqual(["value"]);
    expect(stepOutputs({ step: { id: "s", type: "script", code: "x" } })).toEqual(["result"]);
    expect(stepOutputs({ step: goto("g") })).toEqual([]);
  });
});

describe("browserStepsConfigSchema", () => {
  it("defaults the version and validates the list", () => {
    const parsed = browserStepsConfigSchema.parse({ steps: validSteps });
    expect(parsed.version).toBe(1);
    expect(browserStepsConfigSchema.safeParse({ version: 2, steps: validSteps }).success).toBe(false);
    expect(browserStepsConfigSchema.safeParse({ steps: [] }).success).toBe(false);
  });

  it("maps cross-step issues to the step path", () => {
    const result = browserStepsConfigSchema.safeParse({
      steps: [
        { id: "a", type: "goto", url: "https://x.test" },
        { id: "a", type: "goto", url: "https://y.test" },
      ],
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues[0].path).toEqual(["steps", 1, "id"]);
    }
  });
});

describe("browserStepsJsonSchema", () => {
  const schema = browserStepsJsonSchema();
  const text = JSON.stringify(schema);

  it("declares the browserSteps field kind on the steps field", () => {
    const properties = schema.properties as Record<string, Record<string, unknown>>;
    expect(properties.steps["x-field-kind"]).toBe(BROWSER_STEPS_KIND_ID);
    expect(properties.steps["x-editor-kind"]).toBeUndefined();
    expect(BROWSER_STEPS_KIND_ID).toBe("healthcheck-browser.steps");
  });

  it("is fully inlined and non-recursive", () => {
    expect(text).not.toContain('"$ref"');
    expect(text).not.toContain('"$defs"');
    expect(text.length).toBeLessThan(60_000);
  });

  it("lists every step type and the locator fields", () => {
    for (const type of BROWSER_STEP_TYPES) expect(text).toContain(`"const":"${type}"`);
    for (const field of ["role", "name", "exact", "label", "text", "testId", "placeholder", "css", "nth", "hasText", "fallbacks"]) {
      expect(text).toContain(`"${field}"`);
    }
  });

  it("marks the script code as a javascript editor field", () => {
    expect(text).toContain('"x-editor-types":["javascript"]');
  });
});

import { DEVICE_VIEWPORTS, viewportOfDevice } from "./devices";
describe("device presets", () => {
  it("looks a preset up and refuses unknown names", () => {
    expect(viewportOfDevice({ device: "tablet" })).toBe(DEVICE_VIEWPORTS.tablet);
    expect(viewportOfDevice({ device: "toString" })).toBeUndefined();
    expect(viewportOfDevice({ device: 3 })).toBeUndefined();
  });
});
