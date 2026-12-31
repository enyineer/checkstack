import { describe, expect, it } from "bun:test";
import {
  LOGSTREAM_QUALIFIED_STRATEGY_ID,
  PATTERN_OCCURRENCE_QUALIFIED_COLLECTOR_ID,
  findPatternAlerts,
  watchesPattern,
} from "./pattern-alerts";

const alert = (id: string, patternId: string, streamId = "st1") => ({
  id,
  name: id,
  strategyId: LOGSTREAM_QUALIFIED_STRATEGY_ID,
  config: { streamId },
  collectors: [
    {
      collectorId: PATTERN_OCCURRENCE_QUALIFIED_COLLECTOR_ID,
      config: { patternId },
    },
  ],
});

describe("findPatternAlerts", () => {
  it("keeps only checks watching this pattern in this stream", () => {
    const found = findPatternAlerts({
      configurations: [
        alert("a", "p1"),
        alert("b", "p2"),
        alert("c", "p1", "other"),
        {
          id: "d",
          name: "d",
          strategyId: "healthcheck-http.http",
          config: {},
          collectors: [],
        },
      ],
      streamId: "st1",
      patternId: "p1",
    });
    expect(found.map((c) => c.id)).toEqual(["a"]);
  });

  it("tolerates checks without collectors", () => {
    expect(
      findPatternAlerts({
        configurations: [
          {
            id: "a",
            name: "a",
            strategyId: LOGSTREAM_QUALIFIED_STRATEGY_ID,
            config: { streamId: "st1" },
          },
        ],
        streamId: "st1",
        patternId: "p1",
      }),
    ).toEqual([]);
  });
});

describe("watchesPattern", () => {
  it("needs the logstream strategy, the stream and a pattern-occurrence collector", () => {
    const base = {
      strategyId: LOGSTREAM_QUALIFIED_STRATEGY_ID,
      strategyConfig: { streamId: "st1" },
      collectors: [
        {
          collectorId: PATTERN_OCCURRENCE_QUALIFIED_COLLECTOR_ID,
          config: { patternId: "p1" },
        },
      ],
      streamId: "st1",
      patternId: "p1",
    };
    expect(watchesPattern(base)).toBe(true);
    expect(watchesPattern({ ...base, strategyId: "other.strategy" })).toBe(false);
    expect(watchesPattern({ ...base, patternId: "p2" })).toBe(false);
    expect(
      watchesPattern({
        ...base,
        collectors: [{ collectorId: "logstream.pattern-metric", config: { patternId: "p1" } }],
      }),
    ).toBe(false);
  });
});
