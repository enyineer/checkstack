import "@checkstack/test-utils-frontend/setup";
import { describe, expect, it } from "bun:test";
import {
  fireEvent,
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

  it("colors the severity and leaves the state neutral, and says nothing in color once closed (AI-33)", async () => {
    const at = new Date("2026-06-01T04:38:00Z");
    const row = (id: string, state: "open" | "closed") => ({
      id,
      kindId: "demo.kind",
      kindLabel: "Health check failing",
      icon: "Activity" as const,
      title: `Checkout ${id}`,
      summary: null,
      severity: "critical" as const,
      state,
      systemId: null,
      environmentId: null,
      openedAt: at,
      lastBadAt: at,
      recoveringSince: null,
      closeAt: null,
      closedAt: state === "closed" ? at : null,
      flapCount: 0,
      flapStartedAt: null,
      occurrence: 1,
      headline: { key: "demo.h", default: "4 of 5 requests failed" },
      href: `/problems/${id}`,
    });
    const view = await renderPlugin({
      plugin: problemsPlugin,
      ui: <ProblemsList />,
      apis: [
        mockApi(ProblemsApi, {
          listProblems: async () => ({ problems: [row("a", "open"), row("b", "closed")], total: 2 }),
        }),
      ],
    });
    const [open, closed] = await view.findAllByTestId("problem-severity");
    expect(open!.innerHTML).toContain("status-down");
    expect(closed!.innerHTML).not.toContain("status-down");
    // What was wrong is not news on a closed row.
    expect(view.getAllByTestId("problem-row-headline")).toHaveLength(1);
  });

  it("reaches every row: pages past the first and starts over with other filters", async () => {
    const view = await renderPlugin({
      plugin: problemsPlugin,
      ui: <ProblemsList limit={2} search="checkout" />,
      apis: [
        mockApi(ProblemsApi, {
          listProblems: async ({ offset }) => ({
            problems: [
              {
                id: `p${offset}`,
                kindId: "demo.kind",
                kindLabel: "Demo",
                icon: "Activity" as const,
                title: `Problem at ${offset}`,
                summary: null,
                severity: "info" as const,
                state: "open" as const,
                systemId: null,
                environmentId: null,
                openedAt: new Date(),
                lastBadAt: new Date(),
                recoveringSince: null,
                closeAt: null,
                closedAt: null,
                flapCount: 0,
                flapStartedAt: null,
                occurrence: 1,
                headline: null,
                href: "/problems/x",
              },
            ],
            total: 5,
          }),
        }),
      ],
    });
    await view.findByText("Problem at 0");
    fireEvent.click(view.getByRole("button", { name: "Page 3" }));
    await view.findByText("Problem at 4");
    const inputs = view.calls.filter((c) => c.procedure === "listProblems").map((c) => c.input);
    expect(inputs.at(-1)).toMatchObject({ search: "checkout", limit: 2, offset: 4 });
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
    await waitFor(() => expect(view.container.textContent).toContain("Could not load the problems"));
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
