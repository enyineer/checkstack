import { describe, expect, it } from "bun:test";
import { collapsedPanelIds, fitLayout } from "./fit-layout";

const p = (id: string, x: number, y: number, w: number, h: number) => ({
  id,
  gridPos: { x, y, w, h },
});

describe("fitLayout", () => {
  it("keeps the stored layout when nothing is fitted", () => {
    const panels = [p("a", 0, 0, 12, 8), p("b", 12, 0, 12, 8), p("c", 0, 8, 24, 6)];
    const out = fitLayout({ panels, fitted: new Map() });
    expect(out.get("a")).toEqual({ x: 0, y: 0, w: 12, h: 8 });
    expect(out.get("c")).toEqual({ x: 0, y: 8, w: 24, h: 6 });
  });

  it("aligns side-by-side widgets to the taller one and moves later rows", () => {
    const panels = [p("health", 0, 0, 14, 16), p("activity", 14, 0, 10, 16), p("chart", 0, 16, 24, 8)];
    const out = fitLayout({ panels, fitted: new Map([["health", 15], ["activity", 9]]) });
    expect(out.get("health")).toEqual({ x: 0, y: 0, w: 14, h: 15 });
    // Stretched to the band's new bottom, not left 6 rows short.
    expect(out.get("activity")).toEqual({ x: 14, y: 0, w: 10, h: 15 });
    expect(out.get("chart")).toEqual({ x: 0, y: 15, w: 24, h: 8 });
  });

  it("a short widget next to a taller regular panel stretches to it", () => {
    const panels = [p("widget", 0, 0, 12, 10), p("chart", 12, 0, 12, 8)];
    const out = fitLayout({ panels, fitted: new Map([["widget", 4]]) });
    expect(out.get("widget")?.h).toBe(8);
    expect(out.get("chart")).toEqual({ x: 12, y: 0, w: 12, h: 8 });
  });

  it("an empty widget's row collapses and everything below moves up", () => {
    const panels = [p("ann", 0, 0, 24, 3), p("health", 0, 3, 24, 14)];
    const out = fitLayout({ panels, fitted: new Map([["ann", 0], ["health", 10]]) });
    expect(out.get("ann")?.h).toBe(0);
    expect(out.get("health")).toEqual({ x: 0, y: 0, w: 24, h: 10 });
  });

  it("growing a widget pushes the rows below down", () => {
    const panels = [p("welcome", 0, 0, 24, 4), p("chart", 0, 4, 12, 8), p("stat", 12, 4, 12, 8)];
    const out = fitLayout({ panels, fitted: new Map([["welcome", 7]]) });
    expect(out.get("chart")?.y).toBe(7);
    expect(out.get("stat")?.y).toBe(7);
  });

  it("panels stacked beside a tall widget keep their offsets", () => {
    const panels = [p("health", 0, 0, 12, 16), p("top", 12, 0, 12, 8), p("bottom", 12, 8, 12, 8)];
    const out = fitLayout({ panels, fitted: new Map([["health", 12]]) });
    // The right column still needs 16 rows, so the widget stretches to 16.
    expect(out.get("health")?.h).toBe(16);
    expect(out.get("bottom")).toEqual({ x: 12, y: 8, w: 12, h: 8 });
  });
});

describe("collapsedPanelIds", () => {
  it("lists the widgets fitted to zero rows so the grid can hide them", () => {
    const positions = fitLayout({
      panels: [p("welcome", 0, 0, 12, 7), p("health", 0, 7, 12, 12), p("activity", 0, 19, 12, 9)],
      fitted: new Map([
        ["welcome", 7],
        ["health", 0],
        ["activity", 0],
      ]),
    });
    expect([...collapsedPanelIds({ positions })].toSorted()).toEqual(["activity", "health"]);
  });

  it("is empty in edit mode (no fitted layout)", () => {
    expect(collapsedPanelIds({ positions: undefined }).size).toBe(0);
  });
});
