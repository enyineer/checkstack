import "../core/test-utils-frontend/src/setup";
import { afterEach, describe, expect, it, spyOn } from "bun:test";
import { resolveStoredText } from "../core/common/src/index";
import { hostPluginRegistry } from "../core/frontend-api/src/host";
import {
  assertNoDefinitionIdLeak,
  mockApi,
  renderPlugin,
  waitFor,
} from "../core/test-utils-frontend/src/index";
import {
  ProblemsApi,
  normalizeStory,
  problemsRoutes,
  type ProblemDetail,
} from "../core/problems-common/src/index";
import { problemStoryCases } from "./problem-story-cases";
import problemsPlugin from "../core/problems-frontend/src/index";

/**
 * Every in-tree problem kind's representative story renders on the problem
 * page without showing a plugin-defined id as text (DESIGN.md R6), and its
 * headline reaches the page. One parametrized test over every kind's real
 * story builder, so a kind that leaks an id, or a builder whose output the page
 * cannot render, fails here.
 */

const at = new Date("2026-06-01T04:38:00Z");

const stories = problemStoryCases.map(({ kind, open }) => ({ kind, story: open }));

function detailOf({ story }: { story: ProblemDetail["story"] }): ProblemDetail {
  return {
    id: "p-1",
    kindId: "demo.kind",
    kindLabel: "Demo kind",
    icon: "Activity",
    title: "A problem",
    summary: null,
    severity: "warning",
    state: "open",
    systemId: null,
    environmentId: null,
    openedAt: at,
    lastBadAt: at,
    recoveringSince: null,
    closeAt: null,
    closedAt: null,
    flapCount: 0,
    flapStartedAt: null,
    occurrence: 1,
    responderUserId: null,
    responderName: null,
    href: "/problems/p-1",
    key: {},
    evidenceAtOpen: {},
    evidenceAtClose: null,
    evidenceLatest: {},
    story,
    storyAtOpen: story,
    hasStory: true,
    recoveryMs: 300_000,
    flapLookbackMs: 3_600_000,
    stableMs: 2_700_000,
    mutedBy: null,
    events: [{ seq: 1, at, type: "opened", severity: "warning", note: null }],
    previousOccurrences: [],
    links: [],
    eventsTruncated: false,
  };
}

afterEach(() => hostPluginRegistry.reset());

describe("every problem kind's story renders without leaking a definition id", () => {
  it("covers all thirteen in-tree kinds", () => {
    expect(stories.length).toBeGreaterThanOrEqual(13);
  });

  // A problem must lead somewhere: every kind names ONE primary step (the
  // button of the action bar: "Open check", "Open run") so nobody has to hunt.
  for (const { kind, story } of stories) {
    it(`${kind}: names exactly one primary next step`, () => {
      const primaries = normalizeStory({ story }).links.filter((link) => link.role === "primary");
      expect(primaries).toHaveLength(1);
    });
  }

  for (const { kind, story } of stories) {
    it(`${kind}: the story is valid and renders its headline, with no plugin-defined id as text`, async () => {
      const errors = spyOn(console, "error");
      const normalized = normalizeStory({ story });
      const view = await renderPlugin({
        plugin: problemsPlugin,
        route: problemsRoutes.routes.detail,
        routeParams: { problemId: "p-1" },
        apis: [mockApi(ProblemsApi, { getProblem: async () => detailOf({ story: normalized }) })],
      });
      const headline = resolveStoredText(normalized.headline);
      await waitFor(() => expect(view.getByTestId("problem-headline").textContent).toContain(headline));
      assertNoDefinitionIdLeak({ container: view.container, label: `${kind} story` });
      // Real stories may list one item in several groups: no React key twice.
      const duplicateKeys = errors.mock.calls
        .map((call) => call.map(String).join(" "))
        .filter((text) => text.includes("same key"));
      errors.mockRestore();
      expect(duplicateKeys).toEqual([]);
    });
  }
});
