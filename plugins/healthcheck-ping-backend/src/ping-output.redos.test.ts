import { describe, expect, it } from "bun:test";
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

// The packet statistics regex of `PingHealthCheckStrategy.parsePingOutput`.
const ORIGINAL = /(\d+) packets transmitted, (\d+) (?:packets )?received/;
const CURRENT = /(?<!\d)(\d+) packets transmitted, (\d+) (?:packets )?received/;

describe("ping packet statistics regex", () => {
  it("captures the same counts as the regex it replaces", () => {
    const inputs = [
      "3 packets transmitted, 3 packets received, 0.0% packet loss",
      "3 packets transmitted, 0 received, 100% packet loss",
      ...randomTexts({
        alphabet: ["1", "2", " packets transmitted, ", "packets ", "received", " ", "x"],
        count: 30_000,
      }),
    ];
    for (const output of inputs) {
      expect(CURRENT.exec(output)?.slice(1)).toEqual(ORIGINAL.exec(output)?.slice(1));
    }
  });

  it("is fast on a long digit run", () => {
    expectFast(() => CURRENT.exec(`${"1".repeat(100_000)}x`));
  });
});
