import { describe, expect, it } from "bun:test";
import {
  UsageReportSchema,
  type ReportLevel,
} from "@checkstack/usage-reporting-common";
import { DROPPED_KEY, encodeFeatureKey, encodeNavKey, encodeRouteKey, LEGACY_REDIRECT_KEY, NOT_FOUND_KEY } from "./counter-keys";
import type { BasicFacts } from "./facts";
import { buildUsageReport, type BuildReportInput } from "./report-builder";

const facts: BasicFacts = {
  version: "1.0.0",
  deployment: "kubernetes",
  runtime: { bun: "1.4.4", os: "linux", arch: "arm64" },
  infrastructure: { queue: "bullmq", cache: "redis" },
  firstPartyPlugins: ["@checkstack/catalog-backend", "@checkstack/catalog-backend"],
  firstPartyPluginIds: ["catalog", "incident", "auth", "healthcheck", "healthcheck-http", "ai"],
  thirdPartyPluginCount: 2,
};

const counters = [
  { key: encodeFeatureKey({ key: "incident.incidents_opened" }) ?? "", count: 7 },
  { key: encodeRouteKey({ routeId: "catalog.systems" }) ?? "", count: 40 },
  { key: encodeNavKey({ source: "sidebar" }) ?? "", count: 30 },
  { key: encodeNavKey({ source: "commandPalette" }) ?? "", count: 5 },
  { key: LEGACY_REDIRECT_KEY, count: 2 },
  { key: NOT_FOUND_KEY, count: 1 },
  // Junk that must never reach the wire.
  { key: "f:Some Free Text From A User", count: 99 },
  { key: "r:/systems/9f1c?token=abc", count: 99 },
  { key: "mystery", count: 99 },
];

const base = (level: ReportLevel): BuildReportInput => ({
  level,
  installationId: "5f1c5a5e-8f5b-4c1e-9f0e-2f9f3c0f8a11",
  periodStart: new Date("2026-03-01T00:00:00.000Z"),
  periodEnd: new Date("2026-03-02T00:00:00.000Z"),
  facts,
  sizes: { "catalog.systems": 37, "auth.users": 4, "not a key!": 5 },
  gauges: { "healthcheck.configurations_by_strategy.healthcheck-http.http": 12, "bad key": 3 },
  labelFolds: new Map([
    ["healthcheck.configurations_by_strategy", "other"],
    ["ai.tool_calls", "third_party"],
  ]),
  counters,
  errors: [
    { kind: "backend", errorClass: "TypeError", locationHash: "0123456789abcdef", pluginId: "catalog", count: 2 },
    { kind: "backend", errorClass: "TypeError", locationHash: "0123456789abcdef", pluginId: "catalog", count: 3 },
    { kind: "frontend", errorClass: "RangeError", locationHash: "fedcba9876543210", pluginId: "unknown", count: 1 },
  ],
});

describe("buildUsageReport", () => {
  it("basic: facts and bucketed sizes only, no usage or errors section", () => {
    const report = buildUsageReport(base("basic"));
    expect(report.level).toBe("basic");
    expect(report.usage).toBeUndefined();
    expect(report.errors).toBeUndefined();
    expect("nodes" in report.basic).toBe(false);
    expect(report.basic.sizes).toEqual({
      "catalog.systems": "11-50",
      "auth.users": "1-10",
    });
    expect(report.basic.plugins).toEqual({
      firstParty: ["@checkstack/catalog-backend"],
      thirdPartyCount: 2,
    });
    expect(report.periodStart).toBe("2026-03-01T00:00:00.000Z");
  });

  it("usage: adds decoded counters, gauges and IA, dropping invalid keys", () => {
    const report = buildUsageReport(base("usage"));
    expect(report.errors).toBeUndefined();
    expect(report.usage?.features).toEqual({
      "healthcheck.configurations_by_strategy.healthcheck-http.http": 12,
      "incident.incidents_opened": 7,
    });
    expect(report.usage?.ia).toEqual({
      routeViews: { "catalog.systems": 40 },
      navSource: { sidebar: 30, commandPalette: 5, breadcrumb: 0, link: 0, other: 0 },
      legacyRedirects: 2,
      notFound: 1,
    });
  });

  it("errors: adds merged fingerprints", () => {
    const report = buildUsageReport(base("errors"));
    expect(report.errors?.fingerprints).toEqual([
      { kind: "backend", errorClass: "TypeError", locationHash: "0123456789abcdef", pluginId: "catalog", count: 5 },
      { kind: "frontend", errorClass: "RangeError", locationHash: "fedcba9876543210", pluginId: "unknown", count: 1 },
    ]);
    expect(report.usage).toBeDefined();
  });

  for (const level of ["basic", "usage", "errors"] as const) {
    it(`${level}: carries no hostname, user id or free text and parses with the shared schema`, () => {
      const report = buildUsageReport(base(level));
      expect(UsageReportSchema.safeParse(report).success).toBe(true);
      const serialized = JSON.stringify(report);
      for (const forbidden of [
        "Some Free Text",
        "token=abc",
        "mystery",
        "localhost",
        "@acme",
        "bad key",
        "not a key",
      ]) {
        expect(serialized).not.toContain(forbidden);
      }
      // Only these top-level fields exist: nothing identifying hides elsewhere.
      expect(Object.keys(report).toSorted()).toEqual(
        ["basic", "errors", "installationId", "level", "periodEnd", "periodStart", "schemaVersion", "usage"]
          .filter((key) => key in report)
          .toSorted(),
      );
    });
  }

  it("caps fingerprints at 200", () => {
    const input = base("errors");
    input.errors = Array.from({ length: 250 }, (_, index) => ({
      kind: "backend" as const,
      errorClass: "Error",
      locationHash: index.toString(16).padStart(16, "0"),
      pluginId: "catalog",
      count: 1,
    }));
    expect(buildUsageReport(input).errors?.fingerprints).toHaveLength(200);
  });

  describe("third-party identifiers never leave the installation", () => {
    const usageInput = (): BuildReportInput => {
      const input = base("errors");
      input.sizes = { "catalog.systems": 3, "acme-billing.invoices": 40 };
      input.gauges = {
        "healthcheck.configurations_by_strategy.healthcheck-http.http": 4,
        "healthcheck.configurations_by_strategy.acme-ping.ping": 2,
        "healthcheck.configurations_by_strategy.acme-ping.pong": 3,
        "acme-billing.things": 9,
      };
      input.counters = [
        { key: encodeFeatureKey({ key: "ai.tool_calls.catalog_listSystems" }) ?? "", count: 5 },
        { key: encodeFeatureKey({ key: "ai.tool_calls.acme-billing_charge" }) ?? "", count: 2 },
        { key: encodeFeatureKey({ key: "ai.tool_calls.acmetool_run" }) ?? "", count: 1 },
        { key: encodeFeatureKey({ key: "acme-billing.invoices_sent" }) ?? "", count: 8 },
        { key: encodeRouteKey({ routeId: "catalog.systems" }) ?? "", count: 3 },
        { key: encodeRouteKey({ routeId: "acme-billing.invoices" }) ?? "", count: 6 },
      ];
      input.errors = [
        { kind: "backend", errorClass: "AcmeBillingError", locationHash: "0123456789abcdef", pluginId: "acme-billing", count: 2 },
        { kind: "frontend", errorClass: "TypeError", locationHash: "0123456789abcdef", pluginId: "unknown", count: 1 },
        { kind: "backend", errorClass: "TypeError", locationHash: "fedcba9876543210", pluginId: "catalog", count: 1 },
      ];
      return input;
    };

    it("drops third-party sizes, feature keys and routes", () => {
      const report = buildUsageReport(usageInput());
      expect(report.basic.sizes).toEqual({ "catalog.systems": "1-10" });
      expect(report.usage?.ia.routeViews).toEqual({ "catalog.systems": 3 });
      expect(Object.keys(report.usage?.features ?? {})).not.toContain("acme-billing.invoices_sent");
      expect(Object.keys(report.usage?.features ?? {})).not.toContain("acme-billing.things");
    });

    it("folds third-party strategy ids into other", () => {
      const features = buildUsageReport(usageInput()).usage?.features;
      expect(features).toMatchObject({
        "healthcheck.configurations_by_strategy.healthcheck-http.http": 4,
        "healthcheck.configurations_by_strategy.other": 5,
      });
    });

    it("folds third-party AI tool names into third_party", () => {
      const features = buildUsageReport(usageInput()).usage?.features;
      expect(features).toMatchObject({
        "ai.tool_calls.catalog_listSystems": 5,
        "ai.tool_calls.third_party": 3,
      });
    });

    it("reduces error plugin ids to first-party or unknown and classes to the allowlist", () => {
      const fingerprints = buildUsageReport(usageInput()).errors?.fingerprints ?? [];
      expect(fingerprints).toContainEqual({
        kind: "backend",
        errorClass: "Error",
        locationHash: "0123456789abcdef",
        pluginId: "unknown",
        count: 2,
      });
      expect(fingerprints.map((f) => f.pluginId).toSorted()).toEqual(["catalog", "unknown", "unknown"]);
    });

    it("emits nothing but first-party ids when no first-party set is known", () => {
      const input = usageInput();
      input.facts = { ...facts, firstPartyPluginIds: [] };
      const report = buildUsageReport(input);
      expect(report.basic.sizes).toEqual({});
      expect(report.usage?.features).toEqual({});
      expect(report.usage?.ia.routeViews).toEqual({});
    });

    it("never serialises a third-party name", () => {
      const serialized = JSON.stringify(buildUsageReport(usageInput()));
      for (const forbidden of ["acme", "billing"]) {
        expect(serialized).not.toContain(forbidden);
      }
    });
  });

  it("reports Home views and omits dropped when nothing was dropped", () => {
    const report = buildUsageReport({
      ...base("usage"),
      counters: [{ key: encodeRouteKey({ routeId: "home" }) ?? "", count: 12 }],
    });
    expect(report.usage?.ia.routeViews).toEqual({ home: 12 });
    expect(report.usage).not.toHaveProperty("dropped");
  });

  it("reports how many keys were dropped", () => {
    const report = buildUsageReport({
      ...base("usage"),
      counters: [{ key: DROPPED_KEY, count: 42 }],
    });
    expect(report.usage?.dropped).toBe(42);
    expect(UsageReportSchema.safeParse(report).success).toBe(true);
  });

  it("never reports dropped below the usage level", () => {
    const report = buildUsageReport({
      ...base("basic"),
      counters: [{ key: DROPPED_KEY, count: 42 }],
    });
    expect(report.usage).toBeUndefined();
  });
});
