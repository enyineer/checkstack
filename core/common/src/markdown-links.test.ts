import { describe, expect, it } from "bun:test";
import { replaceMarkdownLinks } from "./markdown-links";

const LINK = /\[([^\]]+)\]\(([^)]+)\)/g;

const SAMPLES = [
  "",
  "plain text",
  "[a](b)",
  "see [docs](https://x.test) and [more](/y)",
  "[a[b](u)",
  "[[[[a](u)",
  "[](u) [a]() [a](u)",
  "[a] (u) [b](v)",
  "[a](u [b](v)",
  "[a](b]c)",
  "]]] [x](y) ]",
  "[a\nb](c\nd)",
  "[a](b)(c)",
  "[a]([b](c))",
  "[a](",
  "[a]",
  "[",
  "](x)",
  "[x](y)[z](w)",
  "[a](u) [b](",
  "[a](  ) [b](v)",
];

function randomInput(seed: number): string {
  const alphabet = "[]() ab\n";
  let state = seed;
  let out = "";
  for (let i = 0; i < 14; i++) {
    state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
    out += alphabet.charAt(state % alphabet.length);
  }
  return out;
}

describe("replaceMarkdownLinks", () => {
  it("matches the regex it replaces", () => {
    const inputs = [...SAMPLES, ...Array.from({ length: 5000 }, (_, i) => randomInput(i + 1))];
    for (const input of inputs) {
      expect(
        replaceMarkdownLinks({
          text: input,
          replace: ({ label, target }) => `<${target}|${label}>`,
        }),
      ).toBe(input.replaceAll(LINK, "<$2|$1>"));
    }
  });

  it("keeps a rejected link verbatim like a stricter target pattern", () => {
    const strict = /\[([^\]]+)\]\(\s*([^)\s]+)[^)]*\)/g;
    const inputs = [...SAMPLES, ...Array.from({ length: 5000 }, (_, i) => randomInput(i + 7))];
    for (const input of inputs) {
      expect(
        replaceMarkdownLinks({
          text: input,
          replace: ({ label, target }) => {
            const url = /\S+/.exec(target)?.[0];
            return url === undefined ? undefined : `{${url}|${label}}`;
          },
        }),
      ).toBe(input.replaceAll(strict, (_m, label: string, url: string) => `{${url}|${label}}`));
    }
  });

  it("is linear on adversarial input", () => {
    for (const input of [
      "[".repeat(100_000),
      "[a](".repeat(30_000),
      "[a]".repeat(30_000),
      `${"[".repeat(50_000)}${"]".repeat(50_000)}`,
    ]) {
      const start = performance.now();
      replaceMarkdownLinks({ text: input, replace: () => "x" });
      expect(performance.now() - start).toBeLessThan(1000);
    }
  });
});
