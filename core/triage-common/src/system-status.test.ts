import { describe, expect, it } from "bun:test";
import {
  issueStatusForEnvironment,
  overlayStatusVerdicts,
  resolveEnvironmentStatus,
  resolveSystemStatus,
  sinceFromGroups,
  verdictReason,
  verdictsFromGroups,
} from "./system-status";

describe("sinceFromGroups", () => {
  it("maps each group to when its problem began", () => {
    const since = sinceFromGroups({
      groups: [
        {
          systemId: "a",
          since: "2026-12-07T10:00:00.000Z",
          downstream: [
            { systemId: "folded", status: "down", since: "2026-12-07T11:00:00.000Z" },
          ],
        },
        { systemId: "b", since: null, downstream: [] },
        { systemId: "c", since: "not a date", downstream: [] },
      ],
    });
    expect(since.get("a")?.toISOString()).toBe("2026-12-07T10:00:00.000Z");
    expect(since.get("folded")?.toISOString()).toBe("2026-12-07T11:00:00.000Z");
    expect(since.get("b")).toBeNull();
    expect(since.get("c")).toBeNull();
    expect(since.has("d")).toBe(false);
  });
});

describe("verdictsFromGroups / overlayStatusVerdicts", () => {
  const verdicts = verdictsFromGroups({
    groups: [
      {
        systemId: "major",
        status: "down",
        downstream: [{ systemId: "folded", status: "degraded", since: null }],
      },
      { systemId: "minor", status: null, downstream: [] },
    ],
  });

  it("maps each group to its verdict", () => {
    expect(verdicts.get("major")).toBe("down");
    expect(verdicts.get("minor")).toBeNull();
    expect(verdicts.has("clean")).toBe(false);
    // Folded under "major", but it still has a status of its own.
    expect(verdicts.get("folded")).toBe("degraded");
  });

  it("a system with healthy checks and an open major incident is down", () => {
    const [row] = overlayStatusVerdicts({
      items: [{ systemId: "major", status: "up" as const }],
      verdicts,
    });
    expect(row?.status).toBe("down");
  });

  it("a minor-incident-only or issue-free system stays up; no answer keeps health", () => {
    const rows = overlayStatusVerdicts({
      items: [
        { systemId: "minor", status: "up" as const },
        { systemId: "clean", status: "up" as const },
      ],
      verdicts,
    });
    expect(rows.map((r) => r.status)).toEqual(["up", "up"]);
    const [unanswered] = overlayStatusVerdicts({
      items: [{ systemId: "major", status: "up" as const }],
      verdicts: undefined,
    });
    expect(unanswered?.status).toBe("up");
  });
});

describe("resolveSystemStatus", () => {
  it("is the worst of the issue verdict and the measured health", () => {
    expect(resolveSystemStatus({ issueStatus: "down", healthStatus: "up" })).toBe("down");
    expect(resolveSystemStatus({ issueStatus: "degraded", healthStatus: "up" })).toBe("degraded");
    expect(resolveSystemStatus({ issueStatus: null, healthStatus: "down" })).toBe("down");
    expect(resolveSystemStatus({ issueStatus: "degraded", healthStatus: "down" })).toBe("down");
  });

  it("is up for healthy checks without a problem issue (minor incidents are neutral)", () => {
    expect(resolveSystemStatus({ issueStatus: null, healthStatus: "up" })).toBe("up");
  });

  it("a major incident with no checks is down, not no data", () => {
    expect(resolveSystemStatus({ issueStatus: "down", healthStatus: "nodata" })).toBe("down");
    expect(resolveSystemStatus({ issueStatus: "down", healthStatus: undefined })).toBe("down");
  });

  it("is no data only when nothing is known", () => {
    expect(resolveSystemStatus({ issueStatus: null, healthStatus: "nodata" })).toBe("nodata");
    expect(resolveSystemStatus({ issueStatus: null, healthStatus: undefined })).toBe("nodata");
    expect(resolveSystemStatus({ issueStatus: undefined })).toBe("nodata");
  });

  it("maintenance beats no data and up", () => {
    expect(resolveSystemStatus({ issueStatus: "maintenance", healthStatus: "nodata" })).toBe("maintenance");
    expect(resolveSystemStatus({ issueStatus: "maintenance", healthStatus: "up" })).toBe("maintenance");
  });
});

describe("verdictReason", () => {
  const group = {
    issues: [
      { kindReason: "SLO", title: "Checkout latency", status: "degraded" as const },
      { kindReason: "Open incident", title: "Checkout outage", status: "down" as const },
      { kindReason: "Open incident", title: "Minor note", status: null },
    ],
  };

  it("names the worst issue and how many others there are", () => {
    expect(verdictReason({ group, includeTitle: true })).toBe(
      "Open incident: Checkout outage (+1 more)",
    );
  });

  it("names only the kind where the title must not be shown (anonymous wall)", () => {
    expect(verdictReason({ group, includeTitle: false })).toBe("Open incident");
  });

  it("is null without an issue that has a status (only neutral issues, or no group)", () => {
    expect(
      verdictReason({
        group: { issues: [{ kindReason: "Open incident", title: "Minor", status: null }] },
        includeTitle: true,
      }),
    ).toBeNull();
    expect(verdictReason({ group: undefined, includeTitle: true })).toBeNull();
  });
});

describe("environment status", () => {
  const issues = [
    { environmentId: "prod", status: "degraded" as const },
    { environmentId: null, status: "maintenance" as const },
    { environmentId: "staging", status: null },
  ];

  it("applies an environment's own issues plus the system-wide ones", () => {
    expect(issueStatusForEnvironment({ environmentId: "prod", issues })).toBe("degraded");
    expect(issueStatusForEnvironment({ environmentId: "staging", issues })).toBe("maintenance");
    expect(issueStatusForEnvironment({ environmentId: "dev", issues: [] })).toBeNull();
  });

  it("a system-wide major incident turns every environment down", () => {
    const wide = [{ environmentId: null, status: "down" as const }];
    expect(resolveEnvironmentStatus({ environmentId: "prod", healthStatus: "up", issues: wide })).toBe("down");
    expect(resolveEnvironmentStatus({ environmentId: "staging", healthStatus: "up", issues: wide })).toBe("down");
  });

  it("an environment-scoped issue leaves the others alone", () => {
    const scoped = [{ environmentId: "prod", status: "down" as const }];
    expect(resolveEnvironmentStatus({ environmentId: "prod", healthStatus: "up", issues: scoped })).toBe("down");
    expect(resolveEnvironmentStatus({ environmentId: "staging", healthStatus: "up", issues: scoped })).toBe("up");
  });
});
