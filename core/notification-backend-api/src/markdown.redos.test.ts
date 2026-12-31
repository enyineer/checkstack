import { describe, expect, it } from "bun:test";
import { markdownToPlainText } from "./markdown";

/** Pins that the markdown converters stay fast on hostile input. */

function expectFast(run: () => void): void {
  const start = performance.now();
  run();
  expect(performance.now() - start).toBeLessThan(1000);
}

describe("markdownToPlainText tag stripping", () => {
  it("is fast on many unclosed angle brackets", () => {
    expectFast(() => markdownToPlainText({ markdown: "&lt;".repeat(30_000) }));
  });
});
