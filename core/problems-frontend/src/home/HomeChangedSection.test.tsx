import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import { useEffect } from "react";
import {
  cleanup,
  guestPersona,
  mockApi,
  renderPlugin,
  userPersona,
} from "@checkstack/test-utils-frontend";
import {
  filterReadableExtensions,
  useReportHomeLastVisit,
} from "@checkstack/frontend-api";
import { ProblemsApi, type ProblemSummary } from "@checkstack/problems-common";
import problemsPlugin from "../index";
import { HomeChangedSection } from "./HomeChangedSection";

afterEach(() => cleanup());

const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000);

const problem = (over: Partial<ProblemSummary>): ProblemSummary => ({
  id: "p1",
  kindId: "health.check",
  kindLabel: "Health check",
  icon: "Activity",
  title: "checkout-db latency",
  summary: null,
  severity: "error",
  state: "open",
  systemId: null,
  environmentId: null,
  openedAt: minutesAgo(30),
  lastBadAt: minutesAgo(1),
  recoveringSince: null,
  closeAt: null,
  closedAt: null,
  flapCount: 0,
  flapStartedAt: null,
  occurrence: 1,
  href: "/problems/p1",
  ...over,
});

/** Reports the previous visit like the triage plugin does. */
function Visit({ previousVisitAt }: { previousVisitAt: string | null }) {
  const report = useReportHomeLastVisit();
  useEffect(() => {
    report({ loaded: true, previousVisitAt });
  }, [report, previousVisitAt]);
  return null;
}

const mount = ({
  collapsed = false,
  previousVisitAt = minutesAgo(180).toISOString(),
}: { collapsed?: boolean; previousVisitAt?: string | null } = {}) => (
  <>
    <Visit previousVisitAt={previousVisitAt} />
    <HomeChangedSection collapsed={collapsed} setCollapsed={() => {}} />
  </>
);

const settle = () => new Promise((resolve) => setTimeout(resolve, 50));

describe("Home changed section", () => {
  it("groups New / Recovered / Escalated and states the window", async () => {
    let input: unknown;
    const view = await renderPlugin({
      ui: mount(),
      as: userPersona({ rules: [] }),
      apis: [
        mockApi(ProblemsApi, {
          listProblems: async (given: unknown) => {
            input = given;
            return {
              problems: [
                problem({ id: "a", title: "New one", href: "/problems/a" }),
                problem({
                  id: "b",
                  title: "Gone now",
                  state: "closed",
                  openedAt: minutesAgo(100),
                  closedAt: minutesAgo(10),
                  href: "/problems/b",
                }),
                problem({ id: "c", title: "Worse now", openedAt: minutesAgo(900), href: "/problems/c" }),
              ],
              total: 3,
            };
          },
        }),
      ],
    });
    await view.findByText("New one");
    // Rendered through the shared Home section frame.
    expect(view.container.querySelector('[data-section-frame="card"]')).not.toBeNull();
    expect(view.getByText("since your last visit 3 h ago")).toBeTruthy();
    expect(view.getByText("Gone now").closest("a")?.getAttribute("href")).toBe("/problems/b");
    for (const label of ["New", "Recovered", "Escalated"]) {
      expect(view.getByText(label)).toBeTruthy();
    }
    expect((input as { changedSince: string }).changedSince).toBeTruthy();
  });

  it("caps an old last visit at 24h and says so", async () => {
    const view = await renderPlugin({
      ui: mount({ previousVisitAt: minutesAgo(60 * 72).toISOString() }),
      as: userPersona({ rules: [] }),
      apis: [
        mockApi(ProblemsApi, {
          listProblems: async () => ({ problems: [problem({})], total: 1 }),
        }),
      ],
    });
    await view.findByText("in the last 24 h");
  });

  it("renders the header with the counts when collapsed", async () => {
    const view = await renderPlugin({
      ui: mount({ collapsed: true }),
      as: userPersona({ rules: [] }),
      apis: [
        mockApi(ProblemsApi, {
          listProblems: async () => ({
            problems: [problem({ id: "a" }), problem({ id: "b" })],
            total: 2,
          }),
        }),
      ],
    });
    await view.findByText("2 new");
    expect(view.getByText("Changed")).toBeTruthy();
    expect(view.queryByText("since your last visit 3 h ago")).toBeNull();
  });

  it("renders nothing when nothing changed", async () => {
    const view = await renderPlugin({
      ui: <div data-testid="host">{mount()}</div>,
      as: userPersona({ rules: [] }),
      apis: [mockApi(ProblemsApi, { listProblems: async () => ({ problems: [], total: 0 }) })],
    });
    await settle();
    expect(view.getByTestId("host").textContent).toBe("");
  });

  it("says it could not load, with Try again, never 'nothing changed'", async () => {
    const view = await renderPlugin({
      ui: mount(),
      as: userPersona({ rules: [] }),
      apis: [
        mockApi(ProblemsApi, {
          listProblems: async () => {
            throw new Error("backend down");
          },
        }),
      ],
    });
    await view.findByText(/^Could not load the changes\./);
    expect(view.getByText("Try again")).toBeTruthy();
  });

  it("makes no read and renders nothing for a guest", async () => {
    const view = await renderPlugin({
      ui: <div data-testid="host">{mount()}</div>,
      as: guestPersona(),
      apis: [mockApi(ProblemsApi, { listProblems: async () => ({ problems: [problem({})], total: 1 }) })],
    });
    await settle();
    expect(view.getByTestId("host").textContent).toBe("");
    expect(view.calls.filter((call) => call.pluginId === ProblemsApi.pluginId)).toHaveLength(0);
  });

  it("is a hideable lower-band section the shell drops for a guest", () => {
    const extension = (problemsPlugin.extensions ?? []).find((e) => e.id.endsWith("home-changed"));
    expect(extension?.metadata).toMatchObject({ band: "lower", title: "Changed", hideable: true });
    expect(
      filterReadableExtensions({
        extensions: extension ? [extension] : [],
        principal: guestPersona().principal,
      }),
    ).toEqual([]);
  });
});
