import { describe, expect, it } from "bun:test";
import type { SystemSituation } from "@checkstack/catalog-common";
import {
  buildSituationSummary,
  groupCrumb,
  pickFocusedSection,
} from "./hubPage.logic";

const formatTime = (date: Date) => date.toISOString().slice(11, 16);

function situation(overrides: Partial<SystemSituation> = {}): SystemSituation {
  return {
    systemId: "s1",
    sections: [],
    evaluatedAt: new Date("2026-12-08T14:22:00Z"),
    status: "down",
    since: new Date("2026-12-08T13:48:00Z"),
    sinceEnvironmentId: null,
    environments: [],
    failing: [],
    response: { incidents: [], maintenances: [] },
    reach: {
      downstream: [],
      hiddenDownstreamCount: 0,
      statusPageComponents: [],
    },
    coverage: { checkedSources: [], inaccessibleSources: [], failedSources: [] },
    ...overrides,
  };
}

const slo = (name: string, status: "down" | "degraded") => ({
  sourceId: "slo",
  kind: "slo" as const,
  id: name,
  name,
  status,
  since: null,
  locations: null,
  lastResult: null,
  lastResultAt: null,
  href: null,
});

describe("groupCrumb", () => {
  it("is undefined without groups", () => {
    expect(groupCrumb({ groups: [], systemsPath: "/systems" })).toBeUndefined();
    expect(groupCrumb({ groups: undefined, systemsPath: "/systems" })).toBeUndefined();
  });

  it("links one group to the Systems list filtered to it", () => {
    expect(
      groupCrumb({
        groups: [{ id: "g 1", name: "Payments", sortOrder: 1 }],
        systemsPath: "/systems",
      }),
    ).toEqual({ label: "Payments", to: "/systems?group=g%201" });
  });

  it("shows the first group and lists the others in browse order", () => {
    expect(
      groupCrumb({
        groups: [
          { id: "b", name: "Beta", sortOrder: 2 },
          { id: "z", name: "Zeta", sortOrder: 1 },
          { id: "a", name: "Alpha", sortOrder: 1 },
        ],
        systemsPath: "/systems",
      }),
    ).toEqual({
      label: "Alpha",
      to: "/systems?group=a",
      more: [
        { label: "Zeta", to: "/systems?group=z" },
        { label: "Beta", to: "/systems?group=b" },
      ],
    });
  });
});

describe("pickFocusedSection", () => {
  const sections = [
    { id: "maintenance.section", title: "Maintenance" },
    { id: "other", title: "Other" },
    { id: "untitled" },
  ];

  it("matches the section title to the kind, case-insensitively", () => {
    expect(pickFocusedSection({ kind: "maintenance", sections })).toBe(
      "maintenance.section",
    );
    expect(pickFocusedSection({ kind: " MAINTENANCE ", sections })).toBe(
      "maintenance.section",
    );
  });

  it("returns undefined without a kind or a match", () => {
    expect(pickFocusedSection({ kind: null, sections })).toBeUndefined();
    expect(pickFocusedSection({ kind: "", sections })).toBeUndefined();
    expect(pickFocusedSection({ kind: "incident", sections })).toBeUndefined();
  });
});

describe("buildSituationSummary", () => {
  it("is undefined while nothing is known", () => {
    expect(
      buildSituationSummary({ status: undefined, situation: undefined, formatTime }),
    ).toBeUndefined();
  });

  it("says status and since, the open incident and the breaching SLOs", () => {
    const summary = buildSituationSummary({
      status: "down",
      situation: situation({
        response: {
          incidents: [
            {
              id: "i1",
              reference: "INC-208",
              title: "Checkout down",
              status: "investigating",
              severity: "critical",
              forcesStatus: true,
              lastUpdateAt: null,
              href: "/incidents/i1",
            },
          ],
          maintenances: [],
        },
        failing: [slo("Availability", "down"), slo("Latency", "degraded")],
      }),
      formatTime,
    });
    expect(summary).toBe(
      "down since 13:48 · INC-208 investigating · 1 SLO breaching: Availability",
    );
  });

  it("prefers the banner status and omits since when up", () => {
    expect(
      buildSituationSummary({
        status: "up",
        situation: situation({ status: "down" }),
        formatTime,
      }),
    ).toBe("up");
  });

  it("caps the SLO names", () => {
    const summary = buildSituationSummary({
      status: "down",
      situation: situation({
        since: null,
        failing: ["a", "b", "c", "d", "e"].map((n) => slo(n, "down")),
      }),
      formatTime,
    });
    expect(summary).toBe("down · 5 SLOs breaching: a, b, c and 2 more");
  });

  it("reads no data in words", () => {
    expect(
      buildSituationSummary({
        status: "nodata",
        situation: situation({ status: "nodata", since: null }),
        formatTime,
      }),
    ).toBe("no data");
  });
});
