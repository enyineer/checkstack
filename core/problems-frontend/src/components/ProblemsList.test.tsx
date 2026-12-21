import "@checkstack/test-utils-frontend/setup";
import { describe, expect, it } from "bun:test";
import {
  guestPersona,
  mockApi,
  renderPlugin,
  waitFor,
} from "@checkstack/test-utils-frontend";
import { ProblemsApi } from "@checkstack/problems-common";
import problemsPlugin from "../index";
import { ProblemsList, scopedEmptyTitle } from "./ProblemsList";

/**
 * A failed or denied problems read is never shown as "No open problems": the
 * list is the all-clear surface on Home, so a false all-clear there hides an
 * outage.
 */
describe("ProblemsList", () => {
  // listProblems filters per kind in the handler (accessNote): an empty result
  // is never a global all-clear, so it reads "you can see".
  it("shows the scoped empty line for a ready empty result", async () => {
    const view = await renderPlugin({
      plugin: problemsPlugin,
      ui: <ProblemsList emptyTitle="No open problems" emptyVariant="line" />,
      apis: [
        mockApi(ProblemsApi, {
          listProblems: async () => ({ problems: [], total: 0 }),
        }),
      ],
    });
    await view.findByText("No open problems you can see.");
  });

  it("says what is wrong under the title when the problem has a story", async () => {
    const at = new Date("2026-06-01T04:38:00Z");
    const row = (id: string, headline: { key: string; default: string } | null) => ({
      id,
      kindId: "demo.kind",
      kindLabel: "Health check failing",
      icon: "Activity" as const,
      title: `Checkout failing ${id}`,
      summary: null,
      severity: "warning" as const,
      state: "open" as const,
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
      headline,
      href: `/problems/${id}`,
    });
    const view = await renderPlugin({
      plugin: problemsPlugin,
      ui: <ProblemsList emptyTitle="No open problems" emptyVariant="line" />,
      apis: [
        mockApi(ProblemsApi, {
          listProblems: async () => ({
            problems: [
              row("a", { key: "demo.h", default: "4 of 5 requests returned an unexpected status code" }),
              row("b", null),
            ],
            total: 2,
          }),
        }),
      ],
    });
    await view.findByText("4 of 5 requests returned an unexpected status code");
    expect(view.getAllByTestId("problem-row-headline")).toHaveLength(1);
  });

  it("shows an error line, not the empty line, when the read fails", async () => {
    const view = await renderPlugin({
      plugin: problemsPlugin,
      ui: <ProblemsList emptyTitle="No open problems" emptyVariant="line" />,
      apis: [
        mockApi(ProblemsApi, {
          listProblems: async () => {
            throw new Error("backend down");
          },
        }),
      ],
    });
    await view.findByText("Problems could not be loaded.");
    expect(view.queryByText("No open problems.")).toBeNull();
  });

  it("renders nothing and never calls the read for a guest", async () => {
    const view = await renderPlugin({
      plugin: problemsPlugin,
      as: guestPersona(),
      ui: (
        <div data-testid="host">
          <ProblemsList emptyTitle="No open problems" emptyVariant="line" />
        </div>
      ),
      apis: [
        mockApi(ProblemsApi, {
          listProblems: async () => ({ problems: [], total: 0 }),
        }),
      ],
    });
    await waitFor(() => expect(view.getByTestId("host")).toBeTruthy());
    // Let the access verdict settle before asserting nothing rendered.
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(view.getByTestId("host").textContent).toBe("");
    expect(view.calls.some((call) => call.procedure === "listProblems")).toBe(false);
  });

  it("words a filtered empty result as nothing the caller can see", () => {
    expect(scopedEmptyTitle({ title: "No open problems", scope: "all" })).toBe(
      "No open problems",
    );
    expect(scopedEmptyTitle({ title: "No open problems", scope: "visible" })).toBe(
      "No open problems you can see",
    );
  });
});
