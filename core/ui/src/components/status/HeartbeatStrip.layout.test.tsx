import "@checkstack/test-dom-setup";
import { afterEach, describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { cleanup, render } from "@testing-library/react";
import { HeartbeatStrip } from "./HeartbeatStrip";

afterEach(() => cleanup());

const buckets = Array.from({ length: 96 }, () => ({ status: "up" as const }));

/**
 * The strip once gave every tick a non-shrinking 2px minimum (96 ticks = about
 * 290px), so in a narrow card it overflowed onto the uptime percentage and the
 * axis labels. jsdom has no layout, so the contract is pinned on the classes
 * that make the strip shrink and clip instead.
 */
describe("HeartbeatStrip fits the width it is given", () => {
  it("lets every tick shrink and clips instead of overflowing", () => {
    const { container } = render(<HeartbeatStrip buckets={buckets} ariaLabel="24 h" />);
    const strip = container.querySelector('[role="img"]')!;
    expect(strip.className).toContain("overflow-hidden");
    expect(strip.className).toContain("min-w-0");
    const tick = strip.firstElementChild!;
    expect(tick.className).toContain("min-w-0");
    expect(tick.className).not.toMatch(/min-w-\[\d+px\]/);
    expect(tick.className).not.toContain("flex-[1_0_");
  });

  it("keeps the same contract for clickable ticks", () => {
    const { container } = render(
      <HeartbeatStrip buckets={buckets} ariaLabel="24 h" onBucketClick={() => {}} />,
    );
    const tick = container.querySelector("button")!;
    expect(tick.className).toContain("min-w-0");
    expect(tick.className).not.toMatch(/min-w-\[\d+px\]/);
  });

  it("the source has no fixed minimum tick width", () => {
    const source = readFileSync(new URL("./HeartbeatStrip.tsx", import.meta.url), "utf8");
    expect(source).not.toMatch(/min-w-\[\d+px\]/);
  });
});
