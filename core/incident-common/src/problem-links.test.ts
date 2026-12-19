import { describe, expect, it } from "bun:test";
import { ProblemSeveritySchema } from "@checkstack/problems-common";
import {
  incidentDraftFromProblem,
  incidentLinkLabel,
  incidentProblemLink,
  incidentSeverityForProblem,
  problemEventUpdateText,
  problemLinkedUpdateText,
} from "./problem-links";
import { incidentAccess, incidentResource } from "./access";

describe("incidentProblemLink", () => {
  it("is gated on reading the incident itself (link type id incident.incident)", () => {
    expect(incidentProblemLink.linkTypeId).toBe("incident.incident");
    expect(incidentProblemLink.gate).toEqual({
      by: "resource",
      resourceType: incidentResource.type,
      rule: incidentAccess.incident.read,
    });
    expect(incidentProblemLink.href("abc")).toBe("/incidents/abc");
  });

  it("labels a link with the incident reference and title", () => {
    expect(incidentLinkLabel({ number: 12, title: "Payments degraded" })).toBe(
      "INC-12 Payments degraded",
    );
  });
});

describe("incidentDraftFromProblem", () => {
  const problem = {
    title: "HTTP check api-latency failing in production",
    severity: "error" as const,
    systemId: "sys-1",
    kindLabel: "Health check failing",
  };

  it("uses system-level wording: degraded, or unavailable when critical", () => {
    expect(incidentDraftFromProblem({ problem, systemName: "Payments" })).toEqual({
      title: "Payments degraded",
      severity: "major",
      systemIds: ["sys-1"],
    });
    expect(
      incidentDraftFromProblem({
        problem: { ...problem, severity: "critical" },
        systemName: "Payments",
      }).title,
    ).toBe("Payments unavailable");
  });

  it("GUARD: the public draft never carries the problem's own title (check names stay internal)", () => {
    for (const severity of ProblemSeveritySchema.options) {
      for (const systemName of ["Payments", undefined]) {
        const draft = incidentDraftFromProblem({
          problem: { ...problem, severity },
          systemName,
        });
        expect(draft.title).not.toContain("api-latency");
        expect(draft.title).not.toContain(problem.title);
      }
    }
  });

  it("falls back to the kind's label and no systems for a problem without a system", () => {
    expect(
      incidentDraftFromProblem({
        problem: { ...problem, systemId: null, kindLabel: "Satellite disconnected" },
        systemName: undefined,
      }),
    ).toEqual({ title: "Satellite disconnected", severity: "major", systemIds: [] });
  });

  it("maps every problem severity to an incident severity", () => {
    expect(
      ProblemSeveritySchema.options.map((severity) => incidentSeverityForProblem({ severity })),
    ).toEqual(["minor", "major", "major", "critical"]);
  });
});

describe("internal update texts", () => {
  it("lists the problems with their permalinks", () => {
    expect(
      problemLinkedUpdateText({
        verb: "opened",
        problems: [{ title: "api-latency failing", href: "/problems/p1", kindLabel: "Health check failing" }],
      }),
    ).toBe(
      "Opened from the problem(s) below (internal: not shown on status pages).\n\n- Health check failing: [api-latency failing](/problems/p1)",
    );
  });

  it("words each lifecycle event", () => {
    expect(
      problemEventUpdateText({
        eventType: "closed",
        title: "api-latency failing",
        href: "/problems/p1",
        note: "Recovered, flapped 3 times in 40 min",
      }),
    ).toBe(
      "Problem recovered: [api-latency failing](/problems/p1) (Recovered, flapped 3 times in 40 min)",
    );
    expect(
      problemEventUpdateText({ eventType: "opened", title: "x", href: "/problems/p", note: "x" }),
    ).toBe("Problem opened: [x](/problems/p)");
  });
});
