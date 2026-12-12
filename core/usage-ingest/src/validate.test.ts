import { describe, expect, it } from "bun:test";
import { z } from "zod";
import {
  usageReportSchemas,
  UsageReportSchemaV1,
} from "@checkstack/usage-reporting-common/report";
import {
  isRateLimited,
  parseReportBody,
  utcDay,
  type ReportSchemas,
} from "./validate";
import { makeReport, NOW } from "./fixtures";

describe("parseReportBody", () => {
  it("accepts a valid report and normalises periodStart", () => {
    const result = parseReportBody({
      text: JSON.stringify(makeReport({ periodStart: "2026-12-08T00:00:00Z" })),
      now: NOW,
    });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.periodStart).toBe("2026-12-08T00:00:00.000Z");
  });

  it("accepts the Home route id and the optional dropped counter", () => {
    const report = makeReport({ routeViews: { home: 4, "catalog.systems": 1 } });
    const withDropped = {
      ...report,
      usage: report.usage && { ...report.usage, dropped: 12 },
    };
    for (const body of [report, withDropped]) {
      const result = parseReportBody({ text: JSON.stringify(body), now: NOW });
      expect(result.ok).toBe(true);
    }
  });

  it("still rejects route ids that are not <plugin>.<route> or a shell id", () => {
    const result = parseReportBody({
      text: JSON.stringify(makeReport({ routeViews: { "home page": 1 } })),
      now: NOW,
    });
    expect(result.ok).toBe(false);
  });

  it("rejects malformed JSON and non-objects", () => {
    expect(parseReportBody({ text: "{", now: NOW }).ok).toBe(false);
    expect(parseReportBody({ text: "[]", now: NOW }).ok).toBe(false);
  });

  it("rejects a future schemaVersion with a readable message", () => {
    const result = parseReportBody({
      text: JSON.stringify({ ...makeReport(), schemaVersion: 2 }),
      now: NOW,
    });
    expect(result).toEqual({
      ok: false,
      error: expect.stringContaining("Unsupported schemaVersion 2; this endpoint accepts 1."),
    });
  });

  it("rejects a missing or non-numeric schemaVersion", () => {
    const { schemaVersion: _omitted, ...withoutVersion } = makeReport();
    for (const body of [withoutVersion, { ...makeReport(), schemaVersion: "1" }, { ...makeReport(), schemaVersion: "constructor" }]) {
      expect(parseReportBody({ text: JSON.stringify(body), now: NOW }).ok).toBe(false);
    }
  });

  describe("when a newer schema version exists", () => {
    // A test-only V2: V1 plus a new category. The Worker must keep accepting V1.
    const V2 = UsageReportSchemaV1.extend({
      schemaVersion: z.literal(2),
      extraCategory: z.object({ enabled: z.boolean() }).optional(),
    });
    const schemas: ReportSchemas = { ...usageReportSchemas, 2: V2 };

    it("still accepts a v1 report from an instance that has not upgraded", () => {
      const result = parseReportBody({ text: JSON.stringify(makeReport()), now: NOW, schemas });
      expect(result.ok).toBe(true);
      if (result.ok) expect(result.report.schemaVersion).toBe(1);
    });

    it("accepts a v2 report and validates it with the v2 schema", () => {
      const v2 = { ...makeReport(), schemaVersion: 2, extraCategory: { enabled: true } };
      expect(parseReportBody({ text: JSON.stringify(v2), now: NOW, schemas }).ok).toBe(true);
      const bad = { ...v2, extraCategory: { enabled: "yes" } };
      expect(parseReportBody({ text: JSON.stringify(bad), now: NOW, schemas })).toEqual({
        ok: false,
        error: expect.stringContaining("extraCategory"),
      });
    });

    it("rejects an unknown future version and names what it accepts", () => {
      const result = parseReportBody({
        text: JSON.stringify({ ...makeReport(), schemaVersion: 3 }),
        now: NOW,
        schemas,
      });
      expect(result).toEqual({
        ok: false,
        error: expect.stringContaining("this endpoint accepts 1, 2."),
      });
    });
  });

  it("lists schema issues with their paths", () => {
    const report = { ...makeReport(), installationId: "nope" };
    const result = parseReportBody({ text: JSON.stringify(report), now: NOW });
    expect(result).toEqual({
      ok: false,
      error: expect.stringContaining("installationId"),
    });
  });

  it("rejects stale and future periods", () => {
    const stale = makeReport({ periodStart: "2026-01-01T00:00:00.000Z" });
    const future = makeReport({ periodStart: "2026-12-20T00:00:00.000Z" });
    expect(parseReportBody({ text: JSON.stringify(stale), now: NOW }).ok).toBe(false);
    expect(parseReportBody({ text: JSON.stringify(future), now: NOW }).ok).toBe(false);
  });
});

describe("rate decision", () => {
  it("allows two reports and limits the third", () => {
    expect(isRateLimited({ acceptedToday: 0 })).toBe(false);
    expect(isRateLimited({ acceptedToday: 1 })).toBe(false);
    expect(isRateLimited({ acceptedToday: 2 })).toBe(true);
  });
  it("formats the UTC day", () => {
    expect(utcDay({ date: NOW })).toBe("2026-12-09");
  });
});
