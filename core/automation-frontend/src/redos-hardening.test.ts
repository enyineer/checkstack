import { describe, expect, it } from "bun:test";
import type { OutcomeCondition } from "@checkstack/automation-common";
import { makeProviderAction, suggestActionIdBase } from "./editor/action-helpers";
import { unwrapTemplate } from "./editor/item-summary";
import { subjectConditionSentence } from "./editor/outcomes.logic";
import { describeStepPath } from "./pages/run-labels";

/**
 * Pins the behavior of regexes rewritten to avoid polynomial backtracking
 * (CodeQL js/polynomial-redos), and that each stays fast on hostile input.
 */

function expectFast(run: () => void): void {
  const start = performance.now();
  run();
  expect(performance.now() - start).toBeLessThan(1000);
}

function randomTexts({ alphabet, count }: { alphabet: string[]; count: number }): string[] {
  const out: string[] = [];
  let state = 17;
  for (let n = 0; n < count; n++) {
    let text = "";
    state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
    const length = (state >>> 8) % 10;
    for (let i = 0; i < length; i++) {
      state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
      text += alphabet[(state >>> 8) % alphabet.length];
    }
    out.push(text);
  }
  return out;
}

describe("unwrapTemplate", () => {
  const ORIGINAL = /^\{\{\s*|\s*\}\}$/g;

  it("matches the regex it replaces", () => {
    const inputs = [
      "{{ artifacts.open.incident }}",
      "{{x}}",
      "{{}}",
      "{{ }}",
      "{{}",
      "}}",
      "  }}",
      "{{   ",
      "a }} b }}",
      ...randomTexts({ alphabet: ["{", "{{", "}", "}}", " ", "\n", "a"], count: 20_000 }),
    ];
    for (const text of inputs) {
      expect(unwrapTemplate(text)).toBe(text.replaceAll(ORIGINAL, ""));
    }
  });

  it("is fast on a long whitespace run", () => {
    expectFast(() => unwrapTemplate(`${" ".repeat(100_000)}x`));
  });
});

describe("suggestActionIdBase", () => {
  it("trims surrounding underscores of the slug", () => {
    expect(suggestActionIdBase(makeProviderAction("integration-jira.create_issue"))).toBe(
      "create_issue",
    );
    expect(suggestActionIdBase(makeProviderAction("x.__a--b__"))).toBe("a_b");
    expect(suggestActionIdBase(makeProviderAction("x.9lives"))).toBe("_9lives");
    expect(suggestActionIdBase(makeProviderAction("x.---"))).toBe("action");
  });

  it("is fast on a long inner run", () => {
    expectFast(() => suggestActionIdBase(makeProviderAction(`x.a${"-".repeat(100_000)}b`)));
  });
});

describe("describeStepPath", () => {
  const ORIGINAL = /([a-z_]+)\[(\d+)\]|\.?([a-z_]+)(?=\.|$)/g;
  const original = (path: string): string[][] =>
    [...path.matchAll(ORIGINAL)].map(([, name, index, bare]) => [String(name), String(index), String(bare)]);
  const current = (path: string): string[][] =>
    [...path.matchAll(/(?<![a-z_])([a-z_]+)\[(\d+)\]|\.?(?<![a-z_])([a-z_]+)(?=\.|$)/g)].map(
      ([, name, index, bare]) => [String(name), String(index), String(bare)],
    );

  it("labels nested step paths", () => {
    expect(describeStepPath("actions[0].choose[2].sequence[0]")).toBe("Step 1 › branch 3 › step 1");
    expect(describeStepPath("actions[1].else")).toBe("Step 2 › else");
    expect(describeStepPath("actions[0].repeat")).toBe("Step 1 › loop");
    expect(describeStepPath("weird")).toBe("weird");
  });

  it("finds the same segments as the regex it replaces", () => {
    const inputs = randomTexts({ alphabet: ["a", "b_", ".", "[", "]", "0", "1", "X"], count: 30_000 });
    for (const path of inputs) expect(current(path)).toEqual(original(path));
  });

  it("is fast on a long name without an index", () => {
    expectFast(() => describeStepPath(`${"a".repeat(100_000)}!`));
  });
});

describe("outcome condition predicate", () => {
  const condition: OutcomeCondition = {
    outcome: { id: "maintenance.maintenance_starts", target: { subject: true } },
  };

  it("drops the leading 'System' from the label", () => {
    expect(
      subjectConditionSentence({ condition, label: "System is in maintenance", provision: "one" }),
    ).toBe("This run's system is in maintenance");
  });

  it("is fast on a long whitespace run", () => {
    expectFast(() =>
      subjectConditionSentence({
        condition,
        label: `System${" ".repeat(100_000)}\nx`,
        provision: "one",
      }),
    );
  });
});
