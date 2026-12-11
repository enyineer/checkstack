import "@checkstack/test-utils-frontend/setup";
import { describe, expect, it } from "bun:test";
import { mockApi, renderPlugin } from "@checkstack/test-utils-frontend";
import {
  ProblemsApi,
  problemsRoutes,
  type ProblemDetail,
  type ProblemState,
} from "@checkstack/problems-common";
import problemsPlugin from "../index";

const MIN = 60_000;

function detail({
  state,
  recoveryMs = 5 * MIN,
  flapCount = 0,
}: {
  state: ProblemState;
  recoveryMs?: number;
  flapCount?: number;
}): ProblemDetail {
  const openedAt = new Date("2026-06-01T04:38:00Z");
  return {
    id: "p-1",
    kindId: "satellite.offline",
    kindLabel: "Satellite offline",
    icon: "SatelliteDish",
    title: "Satellite offline: eu-west-probe",
    summary: null,
    severity: "critical",
    state,
    systemId: null,
    environmentId: null,
    openedAt,
    lastBadAt: openedAt,
    recoveringSince: state === "recovering" ? openedAt : null,
    closeAt: null,
    closedAt: state === "closed" ? new Date("2026-06-01T05:23:00Z") : null,
    flapCount,
    flapStartedAt: flapCount > 0 ? openedAt : null,
    occurrence: 1,
    href: "/problems/p-1",
    key: { satelliteId: "sat-1" },
    evidenceAtOpen: { satelliteName: "eu-west-probe" },
    evidenceAtClose: state === "closed" ? { satelliteName: "eu-west-probe" } : null,
    evidenceLatest: { satelliteName: "eu-west-probe" },
    recoveryMs,
    flapLookbackMs: 60 * MIN,
    stableMs: 45 * MIN,
    mutedBy: null,
    events: [],
    previousOccurrences: [],
    links: [],
    eventsTruncated: false,
  };
}

async function renderProblem(problem: ProblemDetail) {
  return renderPlugin({
    plugin: problemsPlugin,
    route: problemsRoutes.routes.detail,
    routeParams: { problemId: problem.id },
    apis: [mockApi(ProblemsApi, { getProblem: async () => problem })],
  });
}

describe("ProblemPage", () => {
  it("names the problem state in the header, never a system's Up / Down", async () => {
    // A problem is not a system: "Down" next to "Vulnerable package" or a
    // recovering problem read as "Down" was wrong. The state pill says it.
    for (const state of ["open", "recovering", "flapping", "closed"] as const) {
      const view = await renderProblem(detail({ state }));
      await view.findByText("Satellite offline: eu-west-probe");
      for (const word of ["Down", "Up", "Degraded"]) {
        expect(view.queryByText(word)).toBeNull();
      }
      view.unmount();
    }
  });

  it("explains a recovery time of 0 and a closed flapping problem in the past tense", async () => {
    const view = await renderProblem(detail({ state: "closed", recoveryMs: 0, flapCount: 1 }));
    expect(await view.findByText("Closes as soon as it is reported fixed")).toBeTruthy();
    const text = view.container.textContent ?? "";
    expect(text).not.toContain("0s healthy before it closes");
    expect(text).toContain("Came back 1 time since");
    expect(text).not.toContain("It closes after");
  });
});
