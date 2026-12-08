import { describe, expect, it } from "bun:test";
import {
  buildPatternAlertDraft,
  describePatternAlert,
  findPatternAlerts,
  suggestAlertDefaults,
  validateAlertForm,
  LOGSTREAM_QUALIFIED_STRATEGY_ID,
  PATTERN_OCCURRENCE_QUALIFIED_COLLECTOR_ID,
} from "./pattern-alert.logic";

describe("suggestAlertDefaults", () => {
  it("alerts on the first error or fatal line within five minutes", () => {
    expect(suggestAlertDefaults({ band: "error" })).toEqual({
      threshold: 1,
      windowMinutes: 5,
    });
    expect(suggestAlertDefaults({ band: "fatal" }).threshold).toBe(1);
  });

  it("tolerates a few warnings and more noise below that", () => {
    expect(suggestAlertDefaults({ band: "warn" }).threshold).toBe(5);
    expect(suggestAlertDefaults({ band: "info" }).threshold).toBe(10);
    expect(suggestAlertDefaults({ band: "debug" }).threshold).toBe(10);
  });
});

describe("validateAlertForm", () => {
  it("accepts whole numbers in range", () => {
    expect(
      validateAlertForm({ threshold: 3, windowMinutes: 15, systemId: "s1" }),
    ).toEqual({});
  });

  it("reports every problem at once", () => {
    const errors = validateAlertForm({
      threshold: 0,
      windowMinutes: 0.5,
      systemId: "",
    });
    expect(errors.threshold).toBeDefined();
    expect(errors.windowMinutes).toBeDefined();
    expect(errors.systemId).toBeDefined();
  });

  it("caps the window at one day", () => {
    expect(
      validateAlertForm({ threshold: 1, windowMinutes: 1441, systemId: "s" })
        .windowMinutes,
    ).toBeDefined();
  });
});

describe("buildPatternAlertDraft", () => {
  const pattern = {
    id: "p1",
    streamId: "st1",
    template: "Connection to <*> refused",
  };

  it("builds the logstream check the AI guidance describes", () => {
    const draft = buildPatternAlertDraft({
      pattern,
      streamName: "api",
      threshold: 1,
      windowMinutes: 5,
      collectorEntryId: "c1",
    });
    expect(draft.strategyId).toBe(LOGSTREAM_QUALIFIED_STRATEGY_ID);
    expect(draft.config).toEqual({ streamId: "st1" });
    expect(draft.intervalSeconds).toBe(300);
    expect(draft.collectors).toEqual([
      {
        id: "c1",
        collectorId: PATTERN_OCCURRENCE_QUALIFIED_COLLECTOR_ID,
        config: { patternId: "p1", windowSeconds: 300 },
        assertions: [
          { field: "occurrenceCount", operator: "equals", value: 0 },
        ],
      },
    ]);
  });

  it("uses lessThan for a threshold above one", () => {
    const draft = buildPatternAlertDraft({
      pattern,
      streamName: "api",
      threshold: 10,
      windowMinutes: 15,
      collectorEntryId: "c1",
    });
    expect(draft.collectors?.[0]?.assertions).toEqual([
      { field: "occurrenceCount", operator: "lessThan", value: 10 },
    ]);
    expect(draft.intervalSeconds).toBe(900);
  });

  it("names the check after the pattern and stream, truncating long templates", () => {
    const draft = buildPatternAlertDraft({
      pattern: { ...pattern, template: "x".repeat(200) },
      streamName: "api",
      threshold: 1,
      windowMinutes: 5,
      collectorEntryId: "c1",
    });
    expect(draft.name.length).toBeLessThan(120);
    expect(draft.name).toContain("api");
    expect(draft.name).toContain("...");
  });
});

describe("describePatternAlert", () => {
  it("phrases a single occurrence", () => {
    expect(describePatternAlert({ threshold: 1, windowMinutes: 1 })).toBe(
      "Unhealthy when this pattern appears at least once in a minute. Checked every minute.",
    );
  });

  it("phrases a count and a longer window", () => {
    expect(describePatternAlert({ threshold: 5, windowMinutes: 15 })).toBe(
      "Unhealthy when this pattern appears 5 or more times in 15 minutes. Checked every 15 minutes.",
    );
  });
});

describe("findPatternAlerts", () => {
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
