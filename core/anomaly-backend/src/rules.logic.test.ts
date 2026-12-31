import { describe, expect, it } from "bun:test";
import { PgDialect } from "drizzle-orm/pg-core";
import { isOpenAnomaly } from "./service";
import {
  buildAnomalyRules,
  countOverriddenSettings,
  decodeAnomalyCursor,
  encodeAnomalyCursor,
  foldAnomalyCounts,
  scopeAnomalyRuleSystemParts,
  summarizeAnomalySettings,
} from "./rules.logic";

const CFG_A = "00000000-0000-4000-8000-00000000000a";
const CFG_B = "00000000-0000-4000-8000-00000000000b";
const CFG_C = "00000000-0000-4000-8000-00000000000c";

describe("summarizeAnomalySettings", () => {
  it("summarizes enabled settings with field rules", () => {
    expect(
      summarizeAnomalySettings({
        settings: {
          enabled: true,
          baselineWindow: "14d",
          notify: false,
          fieldOverrides: { a: { enabled: true }, b: { enabled: false } },
        },
      }),
    ).toBe("Enabled, learns from 14 days, notifications off, 2 own value settings");
  });

  it("says Disabled when detection is off", () => {
    expect(
      summarizeAnomalySettings({
        settings: { enabled: false, baselineWindow: "7d", notify: true },
      }),
    ).toBe("Disabled");
  });
});

describe("countOverriddenSettings", () => {
  it("counts top-level keys once and field overrides per field", () => {
    expect(
      countOverriddenSettings({
        override: {
          enabled: false,
          sensitivity: undefined,
          fieldOverrides: { a: { enabled: true }, b: { enabled: true } },
        },
      }),
    ).toBe(3);
  });
});

describe("buildAnomalyRules", () => {
  it("lists checks with a template, an exception or an open anomaly", () => {
    const rules = buildAnomalyRules({
      templates: [
        {
          configurationId: CFG_A,
          settings: { enabled: true, baselineWindow: "7d", notify: true },
        },
      ],
      assignments: [
        { systemId: "sys-2", configurationId: CFG_B, override: { notify: false } },
        { systemId: "sys-1", configurationId: CFG_B, override: { enabled: false } },
      ],
      activeCounts: new Map([
        [CFG_C, 2],
        [CFG_A, 1],
      ]),
    });

    expect(Object.keys(rules)).toEqual([CFG_A, CFG_B, CFG_C]);
    expect(rules[CFG_A]).toMatchObject({
      hasTemplate: true,
      enabled: true,
      exceptions: [],
      activeAnomalyCount: 1,
    });
    // No template: the built-in defaults; exceptions sorted by system id.
    expect(rules[CFG_B]).toMatchObject({
      hasTemplate: false,
      settingsSummary: "Enabled, learns from 7 days, notifications on",
      exceptions: [
        { systemId: "sys-1", overriddenSettings: 1 },
        { systemId: "sys-2", overriddenSettings: 1 },
      ],
      activeAnomalyCount: 0,
    });
    expect(rules[CFG_C]).toMatchObject({
      hasTemplate: false,
      activeAnomalyCount: 2,
    });
  });

  it("returns an empty record when nothing is configured", () => {
    expect(
      buildAnomalyRules({ templates: [], assignments: [], activeCounts: new Map() }),
    ).toEqual({});
  });
});

describe("foldAnomalyCounts", () => {
  it("splits open rows into active, suspicious and suppressed", () => {
    expect(
      foldAnomalyCounts({
        rows: [
          { state: "anomaly", suppressed: false, count: 3 },
          { state: "suspicious", suppressed: false, count: 2 },
          { state: "anomaly", suppressed: true, count: 4 },
          { state: "suspicious", suppressed: true, count: 1 },
          { state: "recovered", suppressed: false, count: 9 },
        ],
      }),
    ).toEqual({ active: 3, suspicious: 2, suppressed: 5 });
  });
});

describe("anomaly page cursor", () => {
  it("round-trips a microsecond timestamp and id", () => {
    const cursor = {
      startedAt: "2026-06-07 10:00:00.123456",
      id: "3f2b9a4e-1c2d-4e5f-8a9b-0c1d2e3f4a5b",
    };
    expect(decodeAnomalyCursor(encodeAnomalyCursor(cursor))).toEqual(cursor);
  });

  it("rejects malformed or tampered tokens", () => {
    expect(decodeAnomalyCursor("not-a-cursor")).toBeUndefined();
    const sqlish = Buffer.from(
      "2026-06-07 10:00:00'); DROP TABLE anomalies;--|x",
      "utf8",
    ).toString("base64url");
    expect(decodeAnomalyCursor(sqlish)).toBeUndefined();
    const badId = encodeAnomalyCursor({
      startedAt: "2026-06-07 10:00:00",
      id: "not-a-uuid",
    });
    expect(decodeAnomalyCursor(badId)).toBeUndefined();
  });
});

describe("scopeAnomalyRuleSystemParts", () => {
  const assignments = [
    { systemId: "sys-a", configurationId: "c1" },
    { systemId: "sys-private", configurationId: "c2" },
  ];
  const activeRows = [
    { configurationId: "c1", systemId: "sys-a", count: 2 },
    { configurationId: "c1", systemId: "sys-private", count: 5 },
    { configurationId: "c3", systemId: "sys-private", count: 1 },
  ];

  it("drops exceptions and counts of unreadable systems", () => {
    const scoped = scopeAnomalyRuleSystemParts({
      assignments,
      activeRows,
      readable: new Set(["sys-a"]),
    });
    expect(scoped.assignments).toEqual([assignments[0]!]);
    expect([...scoped.activeCounts]).toEqual([["c1", 2]]);
    // A check seen only through an unreadable system is not listed at all.
    const rules = buildAnomalyRules({
      templates: [],
      assignments: scoped.assignments.map((a) => ({ ...a, override: {} })),
      activeCounts: scoped.activeCounts,
    });
    expect(Object.keys(rules)).toEqual(["c1"]);
    expect(JSON.stringify(rules)).not.toContain("sys-private");
  });

  it("no restriction keeps everything and sums per check", () => {
    const scoped = scopeAnomalyRuleSystemParts({
      assignments,
      activeRows,
      readable: undefined,
    });
    expect(scoped.assignments).toHaveLength(2);
    expect(Object.fromEntries(scoped.activeCounts)).toEqual({ c1: 7, c3: 1 });
  });

  it("an empty readable set hides every system part", () => {
    const scoped = scopeAnomalyRuleSystemParts({
      assignments,
      activeRows,
      readable: new Set(),
    });
    expect(scoped.assignments).toEqual([]);
    expect(scoped.activeCounts.size).toBe(0);
  });
});

describe("isOpenAnomaly", () => {
  it("counts confirmed anomalies only, like the Open view", () => {
    const { sql, params } = new PgDialect().sqlToQuery(isOpenAnomaly()!);
    expect(params).toEqual(["anomaly"]);
    expect(sql).toContain("suppressed_at\" is null");
  });
});
