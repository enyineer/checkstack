import { describe, expect, it } from "bun:test";
import { parseBareFrame, parseFrameWithFn, topRepoFrame } from "./fingerprint";

/**
 * The stack-frame parsers replace two regexes that backtrack polynomially on a
 * crafted line (an error message is free text and is part of the stack). They
 * must make exactly the same captures.
 */
const FRAME_WITH_FN = /^\s*at\s+(?:async\s+)?(.+?)\s+\((.+?):\d+:\d+\)\s*$/;
const FRAME_BARE = /^\s*at\s+(?:async\s+)?(.+?):\d+:\d+\s*$/;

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
      "    at Object.handler (/srv/core/foo/src/x.ts:12:34)",
      "    at async run (/srv/plugins/bar/src/y.ts:1:2)",
      "    at /srv/core/foo/src/x.ts:5:6",
      "    at async /srv/core/foo/src/x.ts:5:6",
      "    at new Foo (file:///srv/core/a.ts:1:1)",
      "at   (x:1:2)",
      "Error: boom",
      ...frameLines({
        pieces: ["at", " ", "  ", "async", "(", ")", ":", "1", "f", "\r", "\t", "x.ts", "\u2028"],
        count: 60_000,
        seed: 42,
      }),
    ];
    for (const line of lines) {
      const withFn = FRAME_WITH_FN.exec(line);
      expect(parseFrameWithFn({ line })).toEqual(
        withFn ? { fn: withFn[1]!, file: withFn[2]! } : undefined,
      );
      const bare = FRAME_BARE.exec(line);
      expect(parseBareFrame({ line })).toEqual(bare ? { file: bare[1]! } : undefined);
    }
  });

  it("are linear on crafted lines", () => {
    for (const line of [
      `at ${" ".repeat(100_000)}(x:1:2)`,
      `at a${" (".repeat(50_000)}x:1:2)`,
      `at ${"a ".repeat(50_000)}:1:2`,
      `at async${" ".repeat(100_000)}x`,
    ]) {
      expectFast(() => topRepoFrame({ stack: line }));
    }
  });
});
