import { describe, expect, it } from "bun:test";
import type { SystemSituation } from "@checkstack/catalog-common";
import {
  bannerFactLine,
  buildOutageBanner,
  formatAgoLong,
  formatDuration,
  resolveBannerStatus,
} from "./outageBanner.logic";

const now = new Date("2026-12-08T14:22:00Z");
const formatTime = (date: Date) => date.toISOString().slice(11, 16);

function situation(overrides: Partial<SystemSituation> = {}): SystemSituation {
  return {
    systemId: "s1",
    evaluatedAt: now,
    status: "down",
    since: new Date("2026-12-08T13:48:00Z"),
    sinceEnvironmentId: "prod",
    environments: [
      { environmentId: "prod", name: "production", status: "down" },
      { environmentId: "stg", name: "staging", status: "up" },
    ],
    failing: [
      {
        sourceId: "healthcheck",
        kind: "check",
        id: "c1",
        name: "https /health",
        status: "down",
        since: null,
        locations: { failing: 3, total: 3, labels: ["eu", "us", "ap"] },
        lastResult: "HTTP 503",
        lastResultAt: now,
        href: null,
      },
    ],
    response: {
      incidents: [
        {
          id: "i1",
          reference: "INC-208",
          title: "Checkout down",
          status: "investigating",
          severity: "critical",
          forcesStatus: true,
          lastUpdateAt: new Date("2026-12-08T14:16:00Z"),
          href: "/incidents/i1",
        },
      ],
      maintenances: [],
    },
    reach: {
      downstream: [
        { systemId: "s2", name: "web", status: "down", since: null, depth: 1 },
      ],
      hiddenDownstreamCount: 3,
      statusPageComponents: [
        { statusPageId: "p1", statusPageName: "Public", label: "Checkout", published: true },
      ],
    },
    coverage: { checkedSources: [], inaccessibleSources: [], failedSources: [] },
    ...overrides,
  };
}

describe("formatDuration", () => {
  it("formats seconds, minutes, hours and days", () => {
    expect(formatDuration(45_000)).toBe("45 s");
    expect(formatDuration(34 * 60_000)).toBe("34 min");
    expect(formatDuration(125 * 60_000)).toBe("2 h 5 min");
    expect(formatDuration(120 * 60_000)).toBe("2 h");
    expect(formatDuration(76 * 3_600_000)).toBe("3 d 4 h");
    expect(formatDuration(-5)).toBe("0 s");
  });
  it("says just now under a minute", () => {
    expect(formatAgoLong({ from: new Date(now.getTime() - 10_000), now })).toBe(
      "just now",
    );
    expect(formatAgoLong({ from: new Date(now.getTime() - 360_000), now })).toBe(
      "6 min ago",
    );
  });
});

describe("resolveBannerStatus", () => {
  it("is the worst of triage and the situation, and the situation alone without triage", () => {
    expect(resolveBannerStatus({ triageStatus: "degraded", situationStatus: "up" })).toBe(
      "degraded",
    );
    expect(resolveBannerStatus({ triageStatus: "down", situationStatus: "up" })).toBe("down");
    expect(resolveBannerStatus({ triageStatus: null, situationStatus: "up" })).toBe("up");
    expect(resolveBannerStatus({ triageStatus: undefined, situationStatus: "down" })).toBe(
      "down",
    );
    expect(
      resolveBannerStatus({ triageStatus: undefined, situationStatus: undefined }),
    ).toBeUndefined();
  });

  it("a system without checks or issues is no data, not a false up", () => {
    expect(resolveBannerStatus({ triageStatus: null, situationStatus: "nodata" })).toBe(
      "nodata",
    );
    expect(resolveBannerStatus({ triageStatus: null, situationStatus: undefined })).toBe(
      "nodata",
    );
  });
});

describe("buildOutageBanner", () => {
  it("is hidden for up, no data and paused", () => {
    for (const status of ["up", "nodata", "paused"] as const) {
      expect(buildOutageBanner({ status, situation: situation(), now })).toBeNull();
    }
    expect(buildOutageBanner({ status: undefined, situation: situation(), now })).toBeNull();
  });

  it("builds the four down facts as a label grid", () => {
    expect(
      buildOutageBanner({ status: "down", situation: situation(), now, formatTime }),
    ).toEqual({
      status: "down",
      facts: [
        {
          id: "since",
          label: "Down for",
          lead: "34 min",
          text: "since 13:48 in production",
        },
        {
          id: "failing",
          label: "Failing",
          text: "https /health from 3 of 3 locations · HTTP 503",
        },
        {
          id: "response",
          label: "Response",
          link: { text: "INC-208", href: "/incidents/i1" },
          text: "investigating · updated 6 min ago",
        },
        {
          id: "reach",
          label: "Reach",
          text: "4 dependent systems · 1 status page component",
        },
      ],
    });
  });

  it("omits facts it has nothing to say about", () => {
    const bare = situation({
      since: null,
      failing: [],
      response: { incidents: [], maintenances: [] },
      reach: { downstream: [], hiddenDownstreamCount: 0, statusPageComponents: [] },
    });
    expect(buildOutageBanner({ status: "degraded", situation: bare, now, formatTime })).toEqual({
      status: "degraded",
      facts: [],
    });
    expect(buildOutageBanner({ status: "down", situation: undefined, now })?.facts).toEqual(
      [],
    );
  });

  it("counts more failing items and more incidents", () => {
    const base = situation();
    const more = situation({
      failing: [...base.failing, { ...base.failing[0], id: "c2", locations: null, lastResult: null }],
      response: {
        incidents: [
          { ...base.response.incidents[0], forcesStatus: false, reference: "INC-1" },
          { ...base.response.incidents[0], reference: "INC-2", lastUpdateAt: null },
        ],
        maintenances: [],
      },
    });
    const banner = buildOutageBanner({ status: "down", situation: more, now, formatTime });
    const byId = (id: string) => banner?.facts.find((fact) => fact.id === id);
    expect(byId("failing")?.text).toBe(
      "https /health from 3 of 3 locations · HTTP 503 · 1 more failing",
    );
    // The incident forcing the status wins over the first one.
    expect(byId("response")?.link?.text).toBe("INC-2");
    expect(byId("response")?.text).toBe("investigating · 1 more open");
  });

  it("uses the maintenance variant", () => {
    const inMaintenance = situation({
      status: "maintenance",
      response: {
        incidents: [],
        maintenances: [
          {
            id: "m1",
            title: "Database upgrade",
            status: "in_progress",
            startsAt: new Date("2026-12-08T14:00:00Z"),
            endsAt: new Date("2026-12-08T15:00:00Z"),
            href: "/maintenance/m1",
          },
        ],
      },
    });
    expect(
      buildOutageBanner({ status: "maintenance", situation: inMaintenance, now, formatTime }),
    ).toEqual({
      status: "maintenance",
      facts: [
        { id: "since", label: "In maintenance", text: "until 15:00 · Database upgrade" },
      ],
    });
  });
});

describe("bannerFactLine", () => {
  it("renders label, lead, link and text as one plain line", () => {
    expect(
      bannerFactLine({
        fact: { id: "since", label: "Down for", lead: "34 min", text: "since 13:48" },
      }),
    ).toBe("Down for: 34 min · since 13:48");
    expect(
      bannerFactLine({
        fact: {
          id: "response",
          label: "Response",
          link: { text: "INC-208", href: "/incidents/i1" },
          text: "investigating",
        },
      }),
    ).toBe("Response: INC-208 investigating");
    expect(
      bannerFactLine({ fact: { id: "since", label: "In maintenance", text: "" } }),
    ).toBe("In maintenance");
  });
});
