import { describe, expect, it } from "bun:test";
import { Glob } from "bun";
import path from "node:path";

/**
 * Guard: every subscription in the docs says which instances run it, and one
 * that is delivered late says how late.
 *
 * `mode` is required by the types, but docs do not compile. An example without
 * one teaches the bug the requirement exists for: a listener that writes to the
 * database once per pod.
 */
const DOCS = path.join(import.meta.dir, "../docs/src/content/docs");
const SUBSCRIBE = /\b(?:onHook|onEntityChanged|eventBus\.subscribe)\(\{/g;

/** The object literal that starts at `start`. */
function literalAt({ text, start }: { text: string; start: number }): string {
  let depth = 0;
  for (let index = start; index < text.length; index++) {
    if (text[index] === "{") depth++;
    else if (text[index] === "}" && --depth === 0) {
      return text.slice(start, index + 1);
    }
  }
  return text.slice(start);
}

export function subscriptionsWithoutMode({ text }: { text: string }): number[] {
  const lines: number[] = [];
  for (const match of text.matchAll(SUBSCRIBE)) {
    const literal = literalAt({
      text,
      start: match.index + match[0].length - 1,
    });
    // `onHook({ hook, listener, options })` in prose names the fields only.
    if (!literal.includes(":")) continue;
    if (
      !/\bmode:/.test(literal) ||
      (literal.includes('"work-queue"') && !literal.includes("staleAfterSeconds"))
    ) {
      lines.push(text.slice(0, match.index).split("\n").length);
    }
  }
  return lines;
}

describe("hook examples in the docs", () => {
  it("finds a subscription without a mode", () => {
    expect(
      subscriptionsWithoutMode({
        text: "x\nonHook({ hook: a, listener: async () => {} });",
      }),
    ).toEqual([2]);
    expect(
      subscriptionsWithoutMode({
        text: 'onHook({ hook: a, options: { mode: "broadcast" } });',
      }),
    ).toEqual([]);
    expect(
      subscriptionsWithoutMode({
        text: 'onHook({ hook: a, options: { mode: "work-queue", workerGroup: "g" } });',
      }),
    ).toEqual([1]);
  });

  it("every example names its mode", async () => {
    const missing: string[] = [];
    for await (const file of new Glob("**/*.{md,mdx}").scan(DOCS)) {
      const text = await Bun.file(path.join(DOCS, file)).text();
      for (const line of subscriptionsWithoutMode({ text })) {
        missing.push(`${file}:${line}`);
      }
    }
    expect(missing).toEqual([]);
  });
});
