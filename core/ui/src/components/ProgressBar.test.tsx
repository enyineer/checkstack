import "@checkstack/test-dom-setup";
import { afterEach, describe, expect, it } from "bun:test";
import { cleanup, render } from "@testing-library/react";
import { ProgressBar, progressPercent } from "./ProgressBar";

afterEach(cleanup);

describe("progressPercent", () => {
  it("is value over max, clamped to 0..100", () => {
    expect(progressPercent({ value: 25, max: 100 })).toBe(25);
    expect(progressPercent({ value: 5, max: 20 })).toBe(25);
    expect(progressPercent({ value: 150, max: 100 })).toBe(100);
    expect(progressPercent({ value: -3, max: 100 })).toBe(0);
  });
  it("is zero for a degenerate max or value", () => {
    expect(progressPercent({ value: 5, max: 0 })).toBe(0);
    expect(progressPercent({ value: Number.NaN, max: 10 })).toBe(0);
  });
});

describe("ProgressBar", () => {
  it("exposes a named progressbar with its value range", () => {
    const { getByRole } = render(
      <ProgressBar value={3} max={10} ariaLabel="Storage used" valueText="3 of 10 GB" tone="warning" />,
    );
    const bar = getByRole("progressbar", { name: "Storage used" });
    expect(bar.getAttribute("aria-valuenow")).toBe("3");
    expect(bar.getAttribute("aria-valuemax")).toBe("10");
    expect(bar.getAttribute("aria-valuetext")).toBe("3 of 10 GB");
    const fill = bar.firstElementChild as HTMLElement;
    expect(fill.style.width).toBe("30%");
    expect(fill.className).toContain("bg-status-warn");
  });
});
