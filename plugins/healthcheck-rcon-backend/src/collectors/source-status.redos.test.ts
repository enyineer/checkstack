import { describe, expect, it } from "bun:test";
import { parseHostnameValue } from "./source-status";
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

describe("parseHostnameValue", () => {
  const ORIGINAL = /^hostname\s*:\s*"?([^"]+)"?$/i;

  it("matches the regex it replaces on trimmed lines", () => {
    const inputs = [
      'hostname: "My CS:GO Server"',
      "hostname : Plain Name",
      'HOSTNAME:"a"',
      'hostname: "a"b"',
      'hostname: ""',
      'hostname: "',
      "hostname:",
      'hostname: " spaced "',
      'hostname:"',
      "hostname:  \"",
      ...randomTexts({ alphabet: ["hostname", ":", " ", '"', "a", "\t"], count: 30_000 }).map(
        (line) => line.trim(),
      ),
    ];
    for (const line of inputs) {
      expect(parseHostnameValue({ line })).toBe(ORIGINAL.exec(line)?.[1]?.trim());
    }
  });

  it("is fast on a long line", () => {
    expectFast(() => parseHostnameValue({ line: `hostname:${" ".repeat(100_000)}"x"y` }));
  });
});

describe("version line", () => {
  it("captures the same text as the regex it replaces on trimmed lines", () => {
    const original = /^version\s*:\s*(.+)$/i;
    const current = /^version\s*:\s*(\S.*)$/i;
    const inputs = randomTexts({ alphabet: ["version", ":", " ", "1.0", "\r", "x"], count: 30_000 }).map(
      (line) => line.trim(),
    );
    for (const line of inputs) {
      expect(current.exec(line)?.[1]?.trim()).toBe(original.exec(line)?.[1]?.trim());
    }
    const start = performance.now();
    current.exec(`version:${" ".repeat(100_000)}\r`);
    expect(performance.now() - start).toBeLessThan(1000);
  });
});
