import { describe, expect, it } from "bun:test";
import { truncateBody } from "./normalize";
import { parseSyslog5424 } from "./parse/syslog";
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
  let state = 53;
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

describe("truncateBody", () => {
  it("drops replacement characters left by a cut multi-byte sequence", () => {
    expect(truncateBody({ body: "aé", maxBytes: 2 })).toBe("a");
    expect(truncateBody({ body: "abc", maxBytes: 2 })).toBe("ab");
  });

  it("is fast with many replacement characters before the cut", () => {
    const body = `${"\uFFFD".repeat(50_000)}a${"x".repeat(10)}`;
    expectFast(() => truncateBody({ body, maxBytes: 150_001 }));
  });
});

describe("syslog structured-data params", () => {
  const ORIGINAL = /([A-Za-z0-9._@-]+)="((?:\\.|[^"\\])*)"/g;
  const CURRENT = /(?<![A-Za-z0-9._@-])([A-Za-z0-9._@-]+)="((?:\\.|[^"\\])*)"/g;
  const pairs = (regex: RegExp, text: string): string[][] =>
    [...text.matchAll(regex)].map((match) => [match[1]!, match[2]!]);

  it("finds the same params as the regex it replaces", () => {
    const inputs = [
      ' token="ckls_abc" a.b="x\\"y"',
      ' a=b c="d"',
      ...randomTexts({ alphabet: ["a", "b.", "=", '"', " ", "\\", "-"], count: 30_000 }),
    ];
    for (const text of inputs) expect(pairs(CURRENT, text)).toEqual(pairs(ORIGINAL, text));
  });

  it("parses a token param and stays fast on a long param name", () => {
    const parsed = parseSyslog5424('<11>1 - host app - - [checkstack@50501 token="ckls_t"] msg');
    expect(parsed?.token).toBe("ckls_t");
    expectFast(() => parseSyslog5424(`<11>1 - host app - - [x@1 ${"a".repeat(100_000)}] msg`));
  });
});
