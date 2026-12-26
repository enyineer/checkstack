import "@checkstack/test-utils-frontend/setup";
import { describe, expect, it } from "bun:test";
import {
  fireEvent,
  mockApi,
  renderPlugin,
  userPersona,
  waitFor,
} from "@checkstack/test-utils-frontend";
import {
  ProblemsApi,
  problemsAccess,
  problemsRoutes,
  type ProblemDetail,
  type ProblemState,
} from "@checkstack/problems-common";
import { AuthApi } from "@checkstack/auth-common";
import problemsPlugin from "../index";

const MIN = 60_000;

function detail({
  state,
  recoveryMs = 5 * MIN,
  flapCount = 0,
  backfilled,
  responder,
  overrides = {},
}: {
  overrides?: Partial<ProblemDetail>;
  state: ProblemState;
  recoveryMs?: number;
  flapCount?: number;
  backfilled?: boolean;
  responder?: { userId: string; name: string };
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
    ...(backfilled === undefined ? {} : { backfilled }),
    lastBadAt: openedAt,
    recoveringSince: state === "recovering" ? openedAt : null,
    closeAt: null,
    closedAt: state === "closed" ? new Date("2026-06-01T05:23:00Z") : null,
    flapCount,
    flapStartedAt: flapCount > 0 ? openedAt : null,
    occurrence: 1,
    responderUserId: responder?.userId ?? null,
    responderName: responder?.name ?? null,
    href: "/problems/p-1",
    key: { satelliteId: "sat-1" },
    evidenceAtOpen: { satelliteName: "eu-west-probe" },
    evidenceAtClose: state === "closed" ? { satelliteName: "eu-west-probe" } : null,
    evidenceLatest: { satelliteName: "eu-west-probe" },
    story: { headline: { key: "problems.story.default-headline", default: "Satellite offline" }, findings: [], links: [] },
    storyAtOpen: null,
    hasStory: false,
    recoveryMs,
    flapLookbackMs: 60 * MIN,
    stableMs: 45 * MIN,
    mutedBy: null,
    events: [{ seq: 1, at: openedAt, type: "opened", severity: "critical", note: null }],
    previousOccurrences: [],
    links: [],
    eventsTruncated: false,
    ...overrides,
  };
}

async function renderProblem(
  problem: ProblemDetail,
  options: {
    rules?: string[];
    setProblemResponder?: (input: { id: string; userId: string | null }) => Promise<unknown>;
  } = {},
) {
  return renderPlugin({
    plugin: problemsPlugin,
    route: problemsRoutes.routes.detail,
    routeParams: { problemId: problem.id },
    ...(options.rules ? { as: userPersona({ rules: options.rules }) } : {}),
    apis: [
      mockApi(AuthApi, {
        getCurrentUserProfile: (async () => ({ id: "me", name: "Me", email: "me@example.com" })) as never,
      }),
      mockApi(ProblemsApi, {
        getProblem: async () => problem,
        setProblemResponder: (async (input: { id: string; userId: string | null }) =>
          (options.setProblemResponder ?? (async () => ({ status: "changed", responderUserId: input.userId })))(
            input,
          )) as never,
      }),
    ],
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
    // The recovery rule lives in the folded technical details.
    fireEvent.click(await view.findByRole("button", { name: /Technical details/ }));
    expect(await view.findByText("Closes as soon as it is reported fixed")).toBeTruthy();
    const text = view.container.textContent ?? "";
    expect(text).not.toContain("0s after it recovered");
    expect(text).toContain("Came back once since");
    expect(text).not.toContain("It closes after");
  });

  it("says First seen, not opened, for a problem that predates tracking", async () => {
    const view = await renderProblem(detail({ state: "open", backfilled: true }));
    await view.findByText("Satellite offline: eu-west-probe");
    const text = view.container.textContent ?? "";
    expect(text).toContain("first seen");
    expect(text).toContain("First seen");
    expect(text).toContain("Duration (at least)");
    expect(text).toContain("When first seen");
    expect(text).not.toContain("opened");
    expect(text).not.toContain("Opened");
    view.unmount();

    const normal = await renderProblem(detail({ state: "open" }));
    await normal.findByText("Satellite offline: eu-west-probe");
    const normalText = normal.container.textContent ?? "";
    expect(normalText).toContain("opened");
    expect(normalText).not.toContain("first seen");
    expect(normalText).not.toContain("First seen");
  });

  it("says a problem is gone only when it is, never after a failed read (AI-4)", async () => {
    const page = (getProblem: () => Promise<ProblemDetail>) =>
      renderPlugin({
        plugin: problemsPlugin,
        route: problemsRoutes.routes.detail,
        routeParams: { problemId: "p-1" },
        apis: [mockApi(ProblemsApi, { getProblem })],
      });
    const failed = await page(async () => {
      throw new Error("backend down");
    });
    expect(await failed.findByRole("button", { name: /Retry|Try again/ })).toBeTruthy();
    expect(failed.container.textContent ?? "").not.toMatch(/not found|deleted|does not exist/i);
    failed.unmount();

    const gone = await page(async () => {
      throw Object.assign(new Error("Not Found"), { code: "NOT_FOUND" });
    });
    await waitFor(() => expect(gone.container.textContent ?? "").toMatch(/not found|deleted/i));
  });

  it("shows who is handling the problem", async () => {
    const view = await renderProblem(
      detail({ state: "open", responder: { userId: "u1", name: "Ada" } }),
    );
    expect((await view.findByTestId("problem-responder")).textContent).toBe("Ada is handling it");
    view.unmount();
    const none = await renderProblem(detail({ state: "open" }));
    expect((await none.findByTestId("problem-responder")).textContent).toBe(
      "Nobody is handling it yet",
    );
  });

  describe("responder control", () => {
    const withResponder = detail({ state: "open", responder: { userId: "u1", name: "Ada" } });
    const operator = [problemsAccess.responder.qualifiedId];

    it("lets an operator clear the responder", async () => {
      const calls: Array<{ id: string; userId: string | null }> = [];
      const view = await renderProblem(withResponder, {
        rules: operator,
        setProblemResponder: async (input) => {
          calls.push(input);
          return { status: "changed", responderUserId: null };
        },
      });
      fireEvent.click(await view.findByRole("button", { name: "Stop handling it" }));
      await waitFor(() => expect(calls).toEqual([{ id: "p-1", userId: null }]));
      expect(view.queryByRole("button", { name: "Change" })).not.toBeNull();
    });

    it("offers one way to take a problem nobody handles, and the picker under More actions", async () => {
      const view = await renderProblem(detail({ state: "open" }), { rules: operator });
      expect(await view.findAllByRole("button", { name: "Acknowledge" })).toHaveLength(1);
      const status = view.getByTestId("problem-status");
      expect(status.querySelectorAll("button")).toHaveLength(0);
      fireEvent.click(view.getByRole("button", { name: "More actions" }));
      expect(await view.findByRole("button", { name: "Assign to someone else" })).toBeTruthy();
    });

    it("shows read-only text to a caller without the assign rule", async () => {
      const view = await renderProblem(withResponder, { rules: [] });
      expect((await view.findByTestId("problem-responder")).textContent).toBe("Ada is handling it");
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(view.queryByRole("button", { name: /^(?:Change|Stop handling it|Acknowledge)$/ })).toBeNull();
    });

    it("keeps the previous responder on screen when the change fails", async () => {
      const view = await renderProblem(withResponder, {
        rules: operator,
        setProblemResponder: async () => {
          throw new Error("denied");
        },
      });
      fireEvent.click(await view.findByRole("button", { name: "Stop handling it" }));
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect((await view.findByTestId("problem-responder")).textContent).toBe("Ada is handling it");
    });
  });
});
