import { describe, expect, it } from "bun:test";
import { createDefaultFilterRegistry } from "@checkstack/template-engine";
import { outcomeTriggerSentence, subjectConditionSentence } from "./ai/outcome-summary";
import { explainFilter } from "./explain/explain-filter";
import { extractTemplateSpans } from "./validate-definition";

/**
 * Pins the behavior of regexes rewritten to avoid polynomial backtracking
 * (CodeQL js/polynomial-redos), and that each stays fast on hostile input.
 */

function expectFast(run: () => void): void {
  const start = performance.now();
  run();
  expect(performance.now() - start).toBeLessThan(1000);
}

describe("extractTemplateSpans", () => {
  const ORIGINAL = /\{\{([\s\S]*?)\}\}/g;
  const original = (text: string): string[] =>
    [...text.matchAll(ORIGINAL)].map((match) => match[1] ?? "");

  it("matches the regex it replaces", () => {
    const inputs = [
      "",
      "plain",
      "{{ a }}",
      "x {{ a }} y {{ b\n c }} z",
      "{{{{ a }}}}",
      "{{}}",
      "{{ open",
      "}} {{ a }} }}",
      "{{ a }} {{ b",
      "{{{",
      "{{}",
    ];
    const alphabet = ["{", "{{", "}", "}}", "a", " "];
    for (let seed = 0; seed < 4000; seed++) {
      let text = "";
      let state = seed;
      for (let i = 0; i < 8; i++) {
        state = (state * 7 + 3) % 1009;
        text += alphabet[state % alphabet.length];
      }
      inputs.push(text);
    }
    for (const text of inputs) {
      expect(extractTemplateSpans(text)).toEqual(original(text));
    }
  });

  it("is linear on many unclosed spans", () => {
    expectFast(() => extractTemplateSpans("{{".repeat(100_000)));
  });
});

describe("outcome summary predicate", () => {
  it("drops the leading 'System' from a label", () => {
    expect(
      outcomeTriggerSentence({ label: "System becomes unhealthy", behavior: "each", targetText: "prod" }),
    ).toBe("When any system in prod becomes unhealthy");
    expect(
      outcomeTriggerSentence({ label: "  system \n recovers ", behavior: "all", targetText: "prod" }),
    ).toBe("When every system in prod recover");
    expect(
      outcomeTriggerSentence({ label: "Has open incident", behavior: "each", targetText: "prod" }),
    ).toBe('When any system in prod has "Has open incident"');
    expect(
      subjectConditionSentence({
        conditionLabel: "System",
        match: "any",
        negated: false,
        ifNoSubject: "fail",
      }),
    ).toContain('has "System"');
  });

  it("is fast on a long whitespace run", () => {
    expectFast(() =>
      outcomeTriggerSentence({
        label: `System${" ".repeat(100_000)}\nx`,
        behavior: "each",
        targetText: "prod",
      }),
    );
  });
});

describe("explainFilter left-hand path", () => {
  const filters = createDefaultFilterRegistry();
  const scope = {
    trigger: { id: "t", event: "incident.created", payload: { open: true, list: [1, 2] } },
    artifacts: {},
    variables: {},
  };

  it("reads the path after an optional negation", () => {
    for (const [filter, actual] of [
      ["trigger.payload.open == true", "true"],
      ["!trigger.payload.open", "true"],
      ["  !  trigger.payload.open", "true"],
      ["! trigger.payload.list[1] == 2", "2"],
    ] as const) {
      expect(explainFilter({ filter, scope, filters }).clauses[0]?.actual).toBe(actual);
    }
  });

  it("is fast on a long whitespace run", () => {
    expectFast(() => explainFilter({ filter: `${" ".repeat(100_000)}1`, scope, filters }));
  });
});
