import { describe, test, expect } from "bun:test";
import {
  deriveOverallStatus,
  hasBannerBlock,
  rollupOverallStatus,
  overallStatusLabel,
  OverallStatusSummarySchema,
  type OverallStatus,
} from "./overall-status";
import { BUILTIN_WIDGET_IDS, type PublicStatus } from "./widget-types";
import type { ResolvedBlock } from "./schemas";

let nextId = 0;
const id = () => `b${nextId++}`;

function bannerBlock(status: PublicStatus): ResolvedBlock {
  return {
    id: id(),
    type: BUILTIN_WIDGET_IDS.banner,
    data: { status, title: "x" },
  };
}

function systemHealthBlock(statuses: PublicStatus[]): ResolvedBlock {
  return {
    id: id(),
    type: BUILTIN_WIDGET_IDS.systemHealth,
    data: {
      systems: statuses.map((status, i) => ({ label: `s${i}`, status })),
    },
  };
}

function groupBlock(
  groupStatus: PublicStatus,
  members: PublicStatus[],
): ResolvedBlock {
  return {
    id: id(),
    type: BUILTIN_WIDGET_IDS.groupStatus,
    data: {
      label: "g",
      status: groupStatus,
      systems: members.map((status, i) => ({ label: `m${i}`, status })),
    },
  };
}

/** bars are oldest-first; the LAST bar is "today". */
function uptimeBlock(
  barStatuses: PublicStatus[],
  currentStatus?: PublicStatus,
): ResolvedBlock {
  return {
    id: id(),
    type: BUILTIN_WIDGET_IDS.uptime,
    data: {
      label: "u",
      uptimePct: 99,
      bars: barStatuses.map((status, i) => ({
        date: `2026-06-${String(i + 1).padStart(2, "0")}`,
        uptimePct: 99,
        status,
      })),
      ...(currentStatus ? { currentStatus } : {}),
    },
  };
}

function contentBlock(): ResolvedBlock {
  return {
    id: id(),
    type: BUILTIN_WIDGET_IDS.text,
    data: { markdown: "hello" },
  };
}

describe("deriveOverallStatus", () => {
  test("operational when every signal is operational", () => {
    const result = deriveOverallStatus({
      blocks: [
        systemHealthBlock(["operational", "operational"]),
        bannerBlock("operational"),
        uptimeBlock(["operational", "major_outage"], "operational"), // history never counts
      ],
    });
    expect(result.status).toBe("operational");
    expect(result.label).toBe("All systems operational");
  });

  test("everything down is a major outage", () => {
    const result = deriveOverallStatus({
      blocks: [
        systemHealthBlock(["major_outage", "major_outage"]),
        groupBlock("major_outage", ["major_outage"]),
      ],
    });
    expect(result.status).toBe("major_outage");
    expect(result.label).toBe("Major outage");
  });

  test("some systems down is a partial outage", () => {
    const result = deriveOverallStatus({
      blocks: [
        systemHealthBlock(["operational", "degraded"]),
        groupBlock("major_outage", ["operational"]),
      ],
    });
    expect(result.status).toBe("partial_outage");
    expect(result.label).toBe("Partial outage");
  });

  test("a banner widget is the page's verdict: the header never says something else", () => {
    // The banner covers the customer-facing systems; another block shows a
    // system that is down. The header follows the banner, so the page never
    // shows two different overall verdicts.
    const result = deriveOverallStatus({
      blocks: [
        bannerBlock("partial_outage"),
        systemHealthBlock(["major_outage", "operational"]),
      ],
    });
    expect(result.status).toBe("partial_outage");
    expect(hasBannerBlock({ blocks: [bannerBlock("operational")] })).toBe(true);
    expect(hasBannerBlock({ blocks: [systemHealthBlock(["operational"])] })).toBe(false);
  });

  test("the banner widget and the page header use the same rollup", () => {
    const statuses = ["major_outage", "operational", "degraded"] as const;
    expect(
      deriveOverallStatus({ blocks: [systemHealthBlock([...statuses])] }).status,
    ).toBe(rollupOverallStatus(statuses));
  });

  test("partial_outage beats degraded and maintenance", () => {
    const result = deriveOverallStatus({
      blocks: [
        systemHealthBlock(["degraded", "maintenance"]),
        bannerBlock("partial_outage"),
      ],
    });
    expect(result.status).toBe("partial_outage");
  });

  test("degraded beats maintenance and operational", () => {
    const result = deriveOverallStatus({
      blocks: [systemHealthBlock(["operational", "maintenance", "degraded"])],
    });
    expect(result.status).toBe("degraded");
  });

  test("maintenance is surfaced above operational", () => {
    const result = deriveOverallStatus({
      blocks: [
        systemHealthBlock(["operational", "operational"]),
        bannerBlock("maintenance"),
      ],
    });
    expect(result.status).toBe("maintenance");
    expect(result.label).toBe("Maintenance");
  });

  test("an active outage outranks a maintenance window", () => {
    const result = deriveOverallStatus({
      blocks: [systemHealthBlock(["maintenance", "partial_outage"])],
    });
    expect(result.status).toBe("partial_outage");
  });

  test("unknown fallback for an empty page", () => {
    const result = deriveOverallStatus({ blocks: [] });
    expect(result.status).toBe("unknown");
    expect(result.label).toBe("Status not available");
  });

  test("unknown fallback for a page of only content widgets", () => {
    const result = deriveOverallStatus({
      blocks: [contentBlock(), contentBlock()],
    });
    expect(result.status).toBe("unknown");
  });

  test("explicit unknown signal is outranked by any real status", () => {
    const result = deriveOverallStatus({
      blocks: [systemHealthBlock(["unknown", "operational"])],
    });
    expect(result.status).toBe("operational");
  });

  test("a page reporting only unknown stays unknown", () => {
    const result = deriveOverallStatus({
      blocks: [systemHealthBlock(["unknown", "unknown"])],
    });
    expect(result.status).toBe("unknown");
  });

  test("group's own rolled-up status contributes even with no members", () => {
    const result = deriveOverallStatus({
      blocks: [groupBlock("major_outage", [])],
    });
    expect(result.status).toBe("major_outage");
  });

  test("an uptime widget counts with the status of right now", () => {
    const result = deriveOverallStatus({
      blocks: [uptimeBlock(["operational", "operational"], "degraded")],
    });
    expect(result.status).toBe("degraded");
  });

  test("a bad day in the uptime history is not an outage any more", () => {
    // Today's bar stays red after a short outage; the system is back.
    expect(
      deriveOverallStatus({
        blocks: [uptimeBlock(["operational", "major_outage"], "operational")],
      }).status,
    ).toBe("operational");
    expect(
      deriveOverallStatus({
        blocks: [uptimeBlock(["operational", "major_outage"]), bannerBlock("operational")],
      }).status,
    ).toBe("operational");
  });

  test("uptime widget with no bars contributes nothing", () => {
    const result = deriveOverallStatus({
      blocks: [uptimeBlock([]), bannerBlock("operational")],
    });
    expect(result.status).toBe("operational");
  });

  test("malformed / foreign block data is ignored, not crashed", () => {
    const malformed: ResolvedBlock = {
      id: id(),
      type: BUILTIN_WIDGET_IDS.banner,
      data: { nope: true },
    };
    const foreign: ResolvedBlock = {
      id: id(),
      type: "third-party.widget",
      data: { status: "major_outage" },
    };
    const nullData: ResolvedBlock = {
      id: id(),
      type: BUILTIN_WIDGET_IDS.systemHealth,
      data: null,
    };
    const result = deriveOverallStatus({
      blocks: [malformed, foreign, nullData, bannerBlock("degraded")],
    });
    expect(result.status).toBe("degraded");
  });

  test("output validates against OverallStatusSummarySchema", () => {
    const result = deriveOverallStatus({
      blocks: [bannerBlock("partial_outage")],
    });
    expect(OverallStatusSummarySchema.parse(result)).toEqual(result);
  });

  test("overallStatusLabel covers every status", () => {
    const statuses: OverallStatus[] = [
      "operational",
      "degraded",
      "partial_outage",
      "major_outage",
      "maintenance",
      "unknown",
    ];
    for (const s of statuses) {
      expect(overallStatusLabel(s).length).toBeGreaterThan(0);
    }
  });
});

describe("deriveOverallStatus - open incidents on the page", () => {
  function incidentsBlock(
    incidents: Array<{ impact?: PublicStatus; resolved?: boolean }>,
  ): ResolvedBlock {
    return {
      id: id(),
      type: BUILTIN_WIDGET_IDS.incidents,
      data: {
        incidents: incidents.map((incident, index) => ({
          id: `i${index}`,
          title: "Checkout errors",
          status: incident.resolved ? "resolved" : "investigating",
          severity: "major",
          ...(incident.impact ? { impact: incident.impact } : {}),
          systems: [],
          startedAt: "2026-12-11T10:00:00Z",
          ...(incident.resolved ? { resolvedAt: "2026-12-11T11:00:00Z" } : {}),
          updates: [],
        })),
      },
    };
  }

  test("an open major incident keeps the banner off 'All systems operational'", () => {
    const result = deriveOverallStatus({
      blocks: [
        systemHealthBlock(["operational"]),
        incidentsBlock([{ impact: "degraded" }]),
      ],
    });
    expect(result.status).toBe("degraded");
    expect(result.label).not.toBe("All systems operational");
  });

  test("a resolved or neutral incident does not count", () => {
    const result = deriveOverallStatus({
      blocks: [
        systemHealthBlock(["operational"]),
        incidentsBlock([{ impact: "major_outage", resolved: true }, {}]),
      ],
    });
    expect(result.status).toBe("operational");
  });
});
