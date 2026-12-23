import { describe, expect, it } from "bun:test";
import { extractBuiltinModuleSpecifiers } from "./components/CodeEditor/importSpecifiers";
import { humanizeKey } from "./components/DynamicForm/utils";
import { stripTemplateDelimiters } from "./components/TemplateValueInput";
import { formatMetricUnitValue } from "./formatting/metric-unit";
import { stripMarkdown } from "./utils/strip-markdown";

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
  let state = 41;
  const next = (): number => {
    state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
    return state >>> 8;
  };
  for (let n = 0; n < count; n++) {
    let text = "";
    const length = next() % 12;
    for (let i = 0; i < length; i++) text += alphabet[next() % alphabet.length];
    out.push(text);
  }
  return out;
}

describe("stripTemplateDelimiters", () => {
  const original = (value: string): string =>
    value.replaceAll(/\{\{\s*/g, "").replaceAll(/\s*\}\}/g, "").trim();

  it("matches the regexes it replaces", () => {
    const inputs = [
      "{{ trigger.payload.x }} == 1",
      "}}}",
      " }}}}",
      "a  }} b",
      ...randomTexts({ alphabet: ["{", "{{", "}", "}}", " ", "\n", "a"], count: 20_000 }),
    ];
    for (const value of inputs) expect(stripTemplateDelimiters(value)).toBe(original(value));
  });

  it("is fast on a long whitespace run", () => {
    expectFast(() => stripTemplateDelimiters(`${" ".repeat(100_000)}x`));
  });
});

describe("humanizeKey", () => {
  const ORIGINAL = /([A-Z]+)([A-Z][a-z])/g;
  const CURRENT = /(?<=[A-Z])(?=[A-Z][a-z])/g;

  it("splits an acronym run from the next word like the regex it replaces", () => {
    expect(humanizeKey("HTTPServer")).toBe(humanizeKey("HTTP_Server"));
    const inputs = randomTexts({ alphabet: ["A", "B", "a", "b", "1", " "], count: 30_000 });
    for (const key of inputs) {
      expect(key.replaceAll(CURRENT, " ")).toBe(key.replaceAll(ORIGINAL, "$1 $2"));
    }
  });

  it("is fast on a long capital run", () => {
    expectFast(() => humanizeKey("A".repeat(100_000)));
  });
});

describe("extractBuiltinModuleSpecifiers", () => {
  const ORIGINAL = /^\s*declare\s+module\s+["']([^"']+)["']/gm;
  const original = (text: string): string[] => {
    const out = new Set<string>();
    for (const match of text.matchAll(ORIGINAL)) {
      if (!match[1]!.includes("*")) out.add(match[1]!);
    }
    return [...out].toSorted((a, b) => a.localeCompare(b));
  };

  it("finds the same modules as the regex it replaces", () => {
    const inputs = [
      'declare module "a" {}\n\n  declare module \'b\' {}',
      '\n\n\tdeclare\nmodule "c"',
      ...randomTexts({
        alphabet: ["declare", " ", "module", '"m"', "\n", "\t", "x", "'n'"],
        count: 20_000,
      }),
    ];
    for (const text of inputs) expect(extractBuiltinModuleSpecifiers(text)).toEqual(original(text));
  });

  it("is fast on many blank lines", () => {
    expectFast(() => extractBuiltinModuleSpecifiers(`${"\n".repeat(100_000)}x`));
  });
});

describe("stripMarkdown links", () => {
  it("keeps the link label", () => {
    expect(stripMarkdown("see [docs](https://x.test) now")).toBe("see docs now");
    expect(stripMarkdown("[a[b](u)")).toBe("a[b");
  });

  it("is fast on many unclosed brackets", () => {
    expectFast(() => stripMarkdown("[".repeat(100_000)));
  });
});

describe("formatMetricUnitValue trailing zeros", () => {
  it("drops trailing zeros and a bare dot", () => {
    expect(formatMetricUnitValue({ value: 1.5, unit: "s" })).toBe("1.5 s");
    expect(formatMetricUnitValue({ value: 2, unit: "s" })).toBe("2 s");
    expect(formatMetricUnitValue({ value: 0.1 })).toBe("0.1");
  });
});
