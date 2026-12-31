import { describe, expect, it } from "bun:test";
import {
  buildConfigDiff,
  describeActor,
  describeConfigChange,
  MAX_CHANGE_ENTRIES,
  REDACTED_VALUE,
} from "./config-change-log";

const base = {
  name: "API",
  strategyId: "http",
  intervalSeconds: 60,
  config: { url: "https://a.example", password: "" },
  collectors: [
    { id: "c1", collectorId: "http.status", config: { expected: 200 } },
  ],
};

describe("buildConfigDiff", () => {
  it("reports changed scalar, nested and collector fields by path", () => {
    const changes = buildConfigDiff({
      before: base,
      after: {
        ...base,
        intervalSeconds: 30,
        config: { ...base.config, url: "https://b.example" },
        collectors: [
          { id: "c1", collectorId: "http.status", config: { expected: 204 } },
        ],
      },
    });
    expect(changes).toEqual([
      { path: "collectors.c1.config.expected", before: "200", after: "204" },
      {
        path: "config.url",
        before: "https://a.example",
        after: "https://b.example",
      },
      { path: "intervalSeconds", before: "60", after: "30" },
    ]);
  });

  it("reports a check-level assignment defaults change by path", () => {
    const changes = buildConfigDiff({
      before: base,
      after: { ...base, assignmentDefaults: { recoverySeconds: 300 } },
    });
    expect(changes.map((change) => change.path)).toEqual([
      "assignmentDefaults.recoverySeconds",
    ]);
  });

  it("is empty for an unchanged configuration and ignores collector order", () => {
    expect(
      buildConfigDiff({
        before: {
          ...base,
          collectors: [
            { id: "a", collectorId: "x", config: {} },
            { id: "b", collectorId: "y", config: {} },
          ],
        },
        after: {
          ...base,
          collectors: [
            { id: "b", collectorId: "y", config: {} },
            { id: "a", collectorId: "x", config: {} },
          ],
        },
      }),
    ).toEqual([]);
  });

  it("masks any secret-looking field even if redaction missed it", () => {
    const changes = buildConfigDiff({
      before: { ...base, config: { apiKey: "old-key", token: "t1" } },
      after: { ...base, config: { apiKey: "new-key", token: "t2" } },
    });
    expect(changes).toEqual([
      { path: "config.apiKey", before: REDACTED_VALUE, after: REDACTED_VALUE },
      { path: "config.token", before: REDACTED_VALUE, after: REDACTED_VALUE },
    ]);
    expect(JSON.stringify(changes)).not.toContain("new-key");
  });

  it("records added and removed fields with null on the missing side", () => {
    const changes = buildConfigDiff({
      before: { ...base, config: { url: "u" } },
      after: { ...base, config: { url: "u", method: "HEAD" } },
    });
    expect(changes).toEqual([
      { path: "config.method", before: null, after: "HEAD" },
    ]);
  });

  it("truncates long values and caps the entry count", () => {
    const wide = Object.fromEntries(
      Array.from({ length: 80 }, (_, i) => [`f${String(i).padStart(2, "0")}`, i]),
    );
    const changes = buildConfigDiff({
      before: { ...base, config: {} },
      after: { ...base, config: { ...wide, long: "x".repeat(500) } },
    });
    expect(changes).toHaveLength(MAX_CHANGE_ENTRIES);
    const long = buildConfigDiff({
      before: { ...base, config: {} },
      after: { ...base, config: { long: "x".repeat(500) } },
    });
    expect(long[0]?.after?.length).toBe(200);
  });
});

describe("describeActor", () => {
  it("names who made the change", () => {
    expect(describeActor({ user: undefined, source: "gitops" })).toBe("GitOps");
    expect(
      describeActor({
        user: { type: "user", id: "u1", name: "Ada" },
        source: "api",
      }),
    ).toBe("Ada");
    expect(
      describeActor({ user: { type: "user", id: "u1" }, source: "api" }),
    ).toBe("Unknown user");
    expect(
      describeActor({
        user: { type: "application", id: "a1", name: "CI bot" },
        source: "api",
      }),
    ).toBe("CI bot");
    expect(
      describeActor({
        user: { type: "service", pluginId: "automation" },
        source: "api",
      }),
    ).toBe("automation (service)");
    expect(describeActor({ user: undefined, source: "api" })).toBeNull();
  });
});

describe("describeConfigChange", () => {
  it("summarizes updates with up to three field paths", () => {
    expect(
      describeConfigChange({
        action: "updated",
        configurationName: "API",
        changes: ["a", "b", "c", "d", "e"].map((path) => ({
          path,
          before: null,
          after: "1",
        })),
      }),
    ).toBe("Health check updated: API (a, b, c and 2 more)");
    expect(
      describeConfigChange({
        action: "paused",
        configurationName: "API",
        changes: [],
      }),
    ).toBe("Health check paused: API");
  });
});
