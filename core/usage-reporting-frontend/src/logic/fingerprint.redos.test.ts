import { describe, expect, it } from "bun:test";
import { parseGeckoFrame, parseTopFrame, parseV8Frame } from "./fingerprint";

/**
 * The stack-frame parsers replace two regexes that backtrack polynomially on a
 * crafted line (an error message is free text and is part of the stack). They
 * must make exactly the same captures.
 */
const V8_FRAME = /^\s*at (?:(.+?) \()?(.+?):\d+:\d+\)?\s*$/;
const GECKO_FRAME = /^\s*(.*?)@(.+?):\d+:\d+\s*$/;

function random(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d_2b_79_f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return (t ^ (t >>> 14)) >>> 0;
  };
}

/** Frame-like lines: random pieces, often followed by a `:line:col` tail. */
function frameLines({ pieces, count, seed }: { pieces: string[]; count: number; seed: number }): string[] {
  const next = random(seed);
  return Array.from({ length: count }, () => {
    let line = next() % 3 === 0 ? "" : " at ";
    const length = next() % 10;
    for (let i = 0; i < length; i++) line += pieces[next() % pieces.length];
    if (next() % 2 === 0) {
      line += `:${next() % 3}:${next() % 3}${next() % 2 === 0 ? ")" : ""}${next() % 3 === 0 ? " " : ""}`;
    }
    return line;
  });
}

function expectFast(run: () => void): void {
  const start = performance.now();
  run();
  expect(performance.now() - start).toBeLessThan(1000);
}

describe("stack frame parsers", () => {
  it("make the same captures as the regexes they replace", () => {
    const lines = [
      "    at Foo.bar (https://app.test/assets/index-Dk3jf92x.js:1:2)",
      "    at https://app.test/assets/index.js:3:4",
      "bar@https://app.test/assets/index.js:5:6",
      "@https://app.test/x.js:1:1",
      ...frameLines({
        pieces: ["at", " ", "at ", "(", " (", ")", ":", "1", "f", "\r", "\t", "x.js", "\u2028", "@"],
        count: 60_000,
        seed: 7,
      }),
    ];
    for (const line of lines) {
      const v8 = V8_FRAME.exec(line);
      expect(parseV8Frame({ line })).toEqual(v8 ? { fn: v8[1], location: v8[2]! } : undefined);
      const gecko = GECKO_FRAME.exec(line);
      expect(parseGeckoFrame({ line })).toEqual(
        gecko ? { fn: gecko[1], location: gecko[2]! } : undefined,
      );
    }
  });

  it("are linear on crafted lines", () => {
    for (const stack of [
      `at ${"a (".repeat(50_000)}`,
      `${"@".repeat(100_000)}x`,
      `at ${" ".repeat(100_000)}x:1:2 y`,
      `${" ".repeat(100_000)}@x`,
    ]) {
      expectFast(() => parseTopFrame({ stack }));
    }
  });
});
