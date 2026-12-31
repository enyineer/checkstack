import { describe, expect, it } from "bun:test";
import type { Page } from "playwright-core";
import { describeCaptureFailure, formatLimit, takeScreenshot } from "./capture";

interface FakeOptions {
  /** One entry per call of `page.screenshot`: bytes to return, or an error to throw. */
  shots: Array<number | Error>;
  closed?: boolean;
}

function fakePage({ shots, closed = false }: FakeOptions): { page: Page; calls: Array<{ fullPage: boolean; quality: number }> } {
  const calls: Array<{ fullPage: boolean; quality: number }> = [];
  const queue = [...shots];
  const page = {
    isClosed: () => closed,
    waitForLoadState: async () => {},
    locator: () => ({}),
    viewportSize: () => ({ width: 1280, height: 720 }),
    evaluate: async () => 0,
    screenshot: async (options: { fullPage?: boolean; quality: number }) => {
      calls.push({ fullPage: options.fullPage === true, quality: options.quality });
      const next = queue.shift();
      if (next === undefined) throw new Error("no more fake shots");
      if (next instanceof Error) throw next;
      return Buffer.alloc(next, 1);
    },
  };
  return { page: page as unknown as Page, calls };
}

const base = { maskTargets: [], secretValues: [], maxBytes: 1000 };

describe("takeScreenshot", () => {
  it("returns the first quality that fits", async () => {
    const { page, calls } = fakePage({ shots: [5000, 900] });
    const taken = await takeScreenshot({ ...base, page });
    expect("shot" in taken && taken.shot.buffer.length).toBe(900);
    expect(calls.map((call) => call.quality)).toEqual([60, 40]);
  });

  it("falls back from a full-page shot that is too large to the viewport", async () => {
    // Full page: every quality too large. Viewport: fits at the first quality.
    const { page, calls } = fakePage({ shots: [5000, 5000, 5000, 5000, 800] });
    const taken = await takeScreenshot({ ...base, page, fullPage: true });
    expect("shot" in taken).toBe(true);
    expect(calls.map((call) => call.fullPage)).toEqual([true, true, true, true, false]);
  });

  it("omits as too-large, naming the limit, when even the viewport does not fit", async () => {
    const { page } = fakePage({ shots: Array.from({ length: 4 }, () => 5000) });
    const taken = await takeScreenshot({ ...base, page, maxBytes: 150_000 - 149_000 + 1000 });
    expect(taken).toEqual({
      omitted: { reason: "too-large", message: `larger than the ${formatLimit({ bytes: 2000 })} limit` },
    });
  });

  it("retries a failed shot once (the page was navigating) and keeps the picture", async () => {
    const { page, calls } = fakePage({ shots: [new Error("Execution context was destroyed"), 400] });
    const taken = await takeScreenshot({ ...base, page });
    expect("shot" in taken).toBe(true);
    expect(calls).toHaveLength(2);
  });

  it("omits as capture-failed when the retry fails too, saying why", async () => {
    const { page } = fakePage({
      shots: [new Error("Execution context was destroyed"), new Error("Execution context was destroyed")],
    });
    const taken = await takeScreenshot({ ...base, page });
    expect(taken).toEqual({ omitted: { reason: "capture-failed", message: "the page was navigating" } });
  });

  it("omits as page-closed when the page is already gone", async () => {
    const { page, calls } = fakePage({ shots: [], closed: true });
    const taken = await takeScreenshot({ ...base, page });
    expect(taken).toEqual({ omitted: expect.objectContaining({ reason: "page-closed" }) });
    expect(calls).toHaveLength(0);
  });
});

describe("describeCaptureFailure", () => {
  it("names a navigation, a timeout, and any other error", () => {
    expect(describeCaptureFailure({ error: new Error("Execution context was destroyed, most likely because of a navigation") })).toBe(
      "the page was navigating",
    );
    const timeout = Object.assign(new Error("page.screenshot: Timeout 5000ms exceeded"), { name: "TimeoutError" });
    expect(describeCaptureFailure({ error: timeout })).toBe("taking it timed out");
    expect(describeCaptureFailure({ error: new Error("boom\nstack") })).toBe("the browser could not take it (boom)");
  });
});
