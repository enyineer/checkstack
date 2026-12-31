import { describe, expect, it } from "bun:test";
import {
  boxStyle,
  candidateLocators,
  elementAt,
  elementTitle,
  filterElements,
  pickWarning,
  targetFromElement,
  toViewportPoint,
} from "./snapshot-pick.logic";
import { parseBrowserRun } from "./browser-run.logic";
import { snapshotEnvelope } from "./fixtures";

const elements = parseBrowserRun({ envelope: snapshotEnvelope({ itemId: "e" }), itemId: "e", steps: [] }).snapshot?.elements ?? [];

describe("elementAt", () => {
  it("picks the smallest element under the point", () => {
    const big = { ...elements[0]!, box: { x: 0, y: 0, width: 1000, height: 700 } };
    expect(elementAt({ elements: [big, ...elements], point: { x: 500, y: 280 } })?.name).toBe("Email address");
  });

  it("returns undefined outside every box", () => {
    expect(elementAt({ elements, point: { x: 5, y: 5 } })).toBeUndefined();
  });
});

describe("coordinates", () => {
  it("maps a pointer on the displayed image to viewport pixels", () => {
    const point = toViewportPoint({
      clientX: 150,
      clientY: 60,
      rect: { left: 50, top: 10, width: 400, height: 225 },
      viewport: { width: 1280, height: 720 },
    });
    expect(point.x).toBeCloseTo(320);
    expect(point.y).toBeCloseTo(160);
  });

  it("places boxes in percent", () => {
    expect(boxStyle({ box: { x: 640, y: 360, width: 128, height: 72 }, viewport: { width: 1280, height: 720 } })).toEqual({
      left: "50%",
      top: "50%",
      width: "10%",
      height: "10%",
    });
  });
});

describe("list", () => {
  it("names elements and filters by typed text", () => {
    expect(elementTitle({ element: elements[2]! })).toBe("button 'Log in'");
    expect(filterElements({ elements, query: "forgot" })).toHaveLength(1);
    expect(filterElements({ elements, query: "login-submit" })).toHaveLength(1);
    expect(filterElements({ elements, query: "  " })).toHaveLength(4);
    expect(filterElements({ elements, query: "nothing like this" })).toHaveLength(0);
  });
});

describe("targetFromElement", () => {
  it("puts the best locator first and the other ways to find it as fallbacks", () => {
    const target = targetFromElement({ element: elements[2]! });
    expect(target).toMatchObject({ role: "button", name: "Log in", exact: true });
    expect(target.fallbacks).toEqual([{ role: "button", name: "Log in" }, { testId: "login-submit" }]);
  });

  it("does not repeat a candidate", () => {
    const candidates = candidateLocators({ element: elements[0]! });
    expect(new Set(candidates.map((locator) => JSON.stringify(locator))).size).toBe(candidates.length);
  });

  it("warns when the locator is not unique", () => {
    expect(pickWarning({ element: elements[3]! })).toContain("2 elements");
    expect(pickWarning({ element: elements[0]! })).toBeUndefined();
  });
});
