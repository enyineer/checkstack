import { describe, expect, it } from "bun:test";
import { BROWSER_STEP_TYPES, browserStepSchema } from "@checkstack/healthcheck-browser-common";
import { STEP_CATALOG, STEP_GROUPS, cloneStep, makeStep, newStepId, stepPickerOptions } from "./step-catalog.logic";
import { SAMPLE_STEPS } from "./fixtures";

describe("step catalog", () => {
  it("covers every step type exactly once, in a known group", () => {
    expect(STEP_CATALOG.map((info) => info.type).toSorted()).toEqual([...BROWSER_STEP_TYPES].toSorted());
    for (const info of STEP_CATALOG) expect(STEP_GROUPS).toContain(info.group);
  });

  it("offers every type in the picker, grouped in order", () => {
    const options = stepPickerOptions();
    expect(options).toHaveLength(BROWSER_STEP_TYPES.length);
    const groups = options.map((option) => option.category);
    expect([...new Set(groups)]).toEqual(STEP_GROUPS.filter((group) => groups.includes(group)));
  });

  it("makes a schema-valid step of every type, apart from the fields the user must fill", () => {
    for (const type of BROWSER_STEP_TYPES) {
      const step = makeStep({ type, id: "s1" });
      const parsed = browserStepSchema.safeParse(step);
      // A new step is valid except where a required text is still empty.
      if (!parsed.success) {
        expect(["goto", "fill", "select"]).toContain(type);
      }
      expect(step.type).toBe(type);
    }
  });

  it("generates unique ids and duplicates under a fresh id", () => {
    const id = newStepId({ type: "click", steps: SAMPLE_STEPS });
    expect(SAMPLE_STEPS.some((step) => step.id === id)).toBe(false);
    const copy = cloneStep({ step: SAMPLE_STEPS[3]!, steps: SAMPLE_STEPS });
    expect(copy.id).not.toBe("sign_in");
    expect(copy.type).toBe("click");
    if (copy.type === "click" && SAMPLE_STEPS[3]?.type === "click") {
      expect(copy.target).toEqual(SAMPLE_STEPS[3].target);
      expect(copy.target).not.toBe(SAMPLE_STEPS[3].target);
    }
  });
});
