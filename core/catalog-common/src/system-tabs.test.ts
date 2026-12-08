import { describe, expect, it } from "bun:test";
import {
  isSystemTabVisible,
  isValidSystemTabId,
  orderSystemTabs,
  SystemTabIds,
} from "./system-tabs";
import { SystemSituationSchema } from "./system-situation";

describe("system hub tab contract", () => {
  it("every well-known tab id is unique and URL-safe", () => {
    const ids = Object.values(SystemTabIds);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(isValidSystemTabId(id)).toBe(true);
  });

  it("rejects ids that would not be a clean URL segment", () => {
    for (const bad of ["", "a", "Checks", "1checks", "checks/x", "a".repeat(33)]) {
      expect(isValidSystemTabId(bad)).toBe(false);
    }
  });

  it("orders by order, pins end tabs last, breaks ties by id", () => {
    const ordered = orderSystemTabs([
      { id: "settings", order: 0, pinned: "end" as const },
      { id: "slos", order: 30 },
      { id: "checks", order: 20 },
      { id: "anomalies", order: 20 },
      { id: "overview", order: 10 },
    ]);
    expect(ordered.map((t) => t.id)).toEqual([
      "overview",
      "anomalies",
      "checks",
      "slos",
      "settings",
    ]);
  });

  it("visibility: content, or manager + configurable; overview and settings always", () => {
    const base = { hasContent: false, configurable: true, canManageSystem: false };
    expect(isSystemTabVisible({ id: "checks", ...base })).toBe(false);
    expect(
      isSystemTabVisible({ id: "checks", ...base, canManageSystem: true }),
    ).toBe(true);
    expect(
      isSystemTabVisible({
        id: "anomalies",
        ...base,
        configurable: false,
        canManageSystem: true,
      }),
    ).toBe(false);
    expect(isSystemTabVisible({ id: "checks", ...base, hasContent: true })).toBe(
      true,
    );
    expect(isSystemTabVisible({ id: "overview", ...base })).toBe(true);
    expect(isSystemTabVisible({ id: "settings", ...base })).toBe(true);
  });
});

describe("SystemSituationSchema", () => {
  it("uses the shared status vocabulary (nodata, not no_data)", () => {
    const base = {
      systemId: "s",
      evaluatedAt: new Date(),
      since: null,
      sinceEnvironmentId: null,
      environments: [],
      failing: [],
      response: { incidents: [], maintenances: [] },
      reach: { downstream: [], hiddenDownstreamCount: 0, statusPageComponents: [] },
      coverage: { checkedSources: [], inaccessibleSources: [], failedSources: [] },
    };
    expect(SystemSituationSchema.safeParse({ ...base, status: "nodata" }).success).toBe(true);
    expect(SystemSituationSchema.safeParse({ ...base, status: "no_data" }).success).toBe(false);
  });
});
