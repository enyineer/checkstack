import { describe, expect, it } from "bun:test";
import type { SystemSituation } from "@checkstack/catalog-common";
import {
  type BannerFact,
  bannerFactLine,
  buildOutageBanner,
  dedupeBannerLinks,
  resolveBannerStatus,
} from "./outageBanner.logic";

const now = new Date("2026-12-08T14:22:00Z");
const formatTime = (date: Date) => date.toISOString().slice(11, 16);

function situation(overrides: Partial<SystemSituation> = {}): SystemSituation {
  return {
    systemId: "s1",
    sections: [],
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
      ], failedSources: []
    },
    coverage: { checkedSources: [], inaccessibleSources: [], failedSources: [], sourceLabels: {} },
    ...overrides,
  };
}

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
          label: "Incident",
          link: { text: "INC-208", href: "/incidents/i1" },
          text: "Checkout down (Investigating) · updated 6 min ago",
        },
        {
          id: "reach",
          label: "Impact",
          text: "4 systems depend on it · shown on 1 status page",
        },
      ],
    });
  });

  it("gives a missed SLO as the reason in one plain sentence, not as a failing check", () => {
    const slo = {
      sourceId: "slo",
      kind: "slo" as const,
      id: "o1",
      name: "99.9% over 30 days",
      status: "degraded" as const,
      since: null,
      locations: null,
      lastResult: "SLO missed: up 99.5% of the last 30 days, target 99.9%",
      lastResultAt: null,
      href: "/slos/o1",
    };
    const reason = (failing: SystemSituation["failing"]) =>
      buildOutageBanner({
        status: "degraded",
        situation: situation({ failing }),
        now,
        formatTime,
      })?.facts.find((fact) => fact.id === "failing");
    expect(reason([slo])).toEqual({ id: "failing", label: "Reason", text: slo.lastResult });
    expect(reason([slo, { ...slo, id: "o2" }])?.text).toBe(`${slo.lastResult} · 1 more problem`);
  });

  it("names the dependency that took the system down, the worst first", () => {
    const facts = buildOutageBanner({
      status: "down",
      situation: situation({
        since: null,
        failing: [],
        response: { incidents: [], maintenances: [] },
        reach: { downstream: [], hiddenDownstreamCount: 0, statusPageComponents: [], failedSources: [] },
      }),
      issues: [
        { title: "orders-db is degraded", status: "degraded", causedBySystemId: "db" },
        { title: "payments-service is down", status: "down", causedBySystemId: "pay" },
        { title: "Slow answers", status: "degraded" },
      ],
      now,
      formatTime,
    })?.facts;
    expect(facts).toEqual([
      {
        id: "dependency",
        label: "Reason",
        text: "payments-service is down · 1 more dependency",
      },
    ]);
  });

  it("omits facts it has nothing to say about", () => {
    const bare = situation({
      since: null,
      failing: [],
      response: { incidents: [], maintenances: [] },
      reach: { downstream: [], hiddenDownstreamCount: 0, statusPageComponents: [], failedSources: [] },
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
    expect(byId("response")?.text).toBe("Checkout down (Investigating) · 1 more open");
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
        fact: { id: "since", label: "Down for", lead: "34m", text: "since 13:48" },
      }),
    ).toBe("Down for: 34m · since 13:48");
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

describe("dedupeBannerLinks", () => {
  const facts: BannerFact[] = [
    { id: "response", label: "Response", link: { text: "INC-1", href: "/incidents/1" }, text: "investigating" },
    { id: "since", label: "Down for", lead: "34 min", text: "since 13:48" },
  ];
  it("turns the fact link that duplicates the primary button into plain text", () => {
    const out = dedupeBannerLinks({ facts, primaryHref: "/incidents/1" });
    expect(out[0]?.link).toBeUndefined();
    expect(out[0]?.text).toBe("INC-1 investigating");
    expect(out[1]).toEqual(facts[1]!);
  });
  it("keeps the link when the primary goes elsewhere or there is none", () => {
    expect(dedupeBannerLinks({ facts, primaryHref: "/other" })[0]?.link?.href).toBe("/incidents/1");
    expect(dedupeBannerLinks({ facts, primaryHref: undefined })[0]?.link?.href).toBe("/incidents/1");
  });
});
