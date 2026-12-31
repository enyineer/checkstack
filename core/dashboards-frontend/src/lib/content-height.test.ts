import { describe, expect, it } from "bun:test";
import type { DataFrame } from "@checkstack/dashboards-common";
import {
  EMPTY_PANEL_PX,
  barGaugeContentHeight,
  gaugeContentHeight,
  statContentHeight,
} from "./content-height";

const frames = (count: number, points = 1): DataFrame[] => [
  {
    kind: "timeseries",
    series: Array.from({ length: count }, (_, i) => ({
      id: String(i),
      name: String(i),
      points: Array.from({ length: points }, (_, t) => ({ t, v: t })),
    })),
  },
];

describe("content heights in one column", () => {
  it("leave room for the message of an empty panel", () => {
    for (const height of [statContentHeight, gaugeContentHeight, barGaugeContentHeight]) {
      expect(height({ frames: [], options: {}, width: 340 })).toBe(EMPTY_PANEL_PX);
    }
  });

  it("one number is low, with a trend a little higher", () => {
    const plain = statContentHeight({ frames: frames(1), options: { graphMode: "none" }, width: 340 });
    const trend = statContentHeight({ frames: frames(1, 5), options: { graphMode: "area" }, width: 340 });
    expect(plain).toBeLessThan(100);
    expect(trend).toBeGreaterThan(plain);
  });

  it("grow with the number of rows", () => {
    const options = { graphMode: "none" };
    const two = statContentHeight({ frames: frames(2), options, width: 340 });
    const four = statContentHeight({ frames: frames(4), options, width: 340 });
    expect(four).toBeGreaterThan(two);
    expect(barGaugeContentHeight({ frames: frames(6), options: {}, width: 340 })).toBeGreaterThan(
      barGaugeContentHeight({ frames: frames(2), options: {}, width: 340 }),
    );
  });

  it("a gauge never fills a phone", () => {
    expect(gaugeContentHeight({ frames: frames(1), options: {}, width: 340 })).toBeLessThan(200);
  });
});
