import { describe, expect, it } from "bun:test";
import type { TimeSeries } from "@checkstack/dashboards-common";
import { seriesDisplayNames, shownNote } from "./series-names";

const make = (names: string[], otherCount?: number): TimeSeries[] => [
  ...names.map((name) => ({ id: name, name, points: [] })),
  ...(otherCount === undefined
    ? []
    : [{ id: "other", name: `Other (${otherCount})`, points: [], otherCount }]),
];
const names = (series: TimeSeries[]) => [...seriesDisplayNames({ series }).values()];

describe("seriesDisplayNames", () => {
  it("drops the label key every series shares", () => {
    expect(names(make(["region=af-south-1", "region=eu-west-1"], 5))).toEqual([
      "af-south-1",
      "eu-west-1",
      "Other (5)",
    ]);
  });

  it("keeps names that differ in the key, single series and plain names", () => {
    for (const list of [["a=1", "b=2"], ["region=eu"], ["latency", "region=eu"]]) {
      expect(names(make(list))).toEqual(list);
    }
  });

  it("keeps an equals sign inside the value", () => {
    expect(names(make(["q=a=1", "q=b=2"]))).toEqual(["a=1", "b=2"]);
  });
});

describe("shownNote", () => {
  it("says nothing when every series is drawn", () => {
    expect(shownNote({ series: make(["a", "b"]) })).toBeUndefined();
  });

  it("counts the series behind Other", () => {
    const series = make(["a", "b", "c"], 5);
    expect(shownNote({ series })).toBe("3 of 8 shown, the rest is in Other");
  });

  it("counts what had no room", () => {
    expect(shownNote({ series: make(["a", "b", "c", "d"]), drawn: 3 })).toBe("3 of 4 shown");
    expect(shownNote({ series: make(["a", "b", "c"], 5), drawn: 2 })).toBe("2 of 8 shown");
  });
});
