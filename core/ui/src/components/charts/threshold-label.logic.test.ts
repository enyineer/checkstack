import { describe, expect, it } from "bun:test";
import { placeThresholdLabel, type LabelBox } from "./threshold-label.logic";

const plot: LabelBox = { left: 40, right: 440, top: 10, bottom: 210 };
const flat = (cy: number) =>
  Array.from({ length: 41 }, (_, i) => ({ cx: 40 + i * 10, cy }));

function covers({ box, line }: { box: LabelBox; line: { cx: number; cy: number }[] }) {
  return line.some(
    (p) => p.cx >= box.left && p.cx <= box.right && p.cy >= box.top && p.cy <= box.bottom,
  );
}

describe("placeThresholdLabel", () => {
  it("stands above the line at the right end when nothing is there", () => {
    const place = placeThresholdLabel({ text: "Target 99.9%", lineY: 100, plot, lines: [] });
    expect(place.anchor).toBe("end");
    expect(place.box.bottom).toBeLessThan(100);
  });

  it("goes below the line when the last points run just above it", () => {
    const line = flat(92);
    const place = placeThresholdLabel({ text: "Target 99.9%", lineY: 100, plot, lines: [line] });
    expect(place.box.top).toBeGreaterThan(100);
    expect(covers({ box: place.box, line })).toBe(false);
  });

  it("goes to the left end when the last points cover both sides", () => {
    const line = flat(40).map((p) =>
      p.cx > 300 ? { cx: p.cx, cy: p.cx % 20 === 0 ? 90 : 108 } : p,
    );
    const place = placeThresholdLabel({ text: "Target", lineY: 100, plot, lines: [line] });
    expect(place.anchor).toBe("start");
    expect(covers({ box: place.box, line })).toBe(false);
  });

  it("stays inside the plot at its edges", () => {
    for (const lineY of [10, 210]) {
      const { box } = placeThresholdLabel({ text: "500 ms", lineY, plot, lines: [] });
      expect(box.top).toBeGreaterThanOrEqual(plot.top - 1);
      expect(box.bottom).toBeLessThanOrEqual(plot.bottom + 1);
    }
  });

  it("does not put two labels on one spot", () => {
    const first = placeThresholdLabel({ text: "90%", lineY: 100, plot, lines: [] });
    const second = placeThresholdLabel({
      text: "91%",
      lineY: 97,
      plot,
      lines: [],
      taken: [first.box],
    });
    const apart =
      second.box.right <= first.box.left ||
      second.box.left >= first.box.right ||
      second.box.bottom <= first.box.top ||
      second.box.top >= first.box.bottom;
    expect(apart).toBe(true);
  });
});
