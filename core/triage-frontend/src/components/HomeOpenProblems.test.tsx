import "@checkstack/test-utils-frontend/setup";
import { describe, expect, it } from "bun:test";
import { mockApi, renderPlugin, userPersona } from "@checkstack/test-utils-frontend";
import { ProblemsApi, type ProblemPage } from "@checkstack/problems-common";
import { HOME_PROBLEMS_LIMIT, HomeOpenProblems } from "./HomeOpenProblems";

const opened = new Date("2026-01-01T10:00:00Z");

const page: ProblemPage = {
  total: 1,
  problems: [
    {
      id: "p-1",
      kindId: "queue.lag",
      kindLabel: "Queue lag",
      icon: "Gauge",
      title: "Background jobs are falling behind",
      summary: null,
      severity: "warning",
      state: "open",
      systemId: null,
      environmentId: null,
      openedAt: opened,
      lastBadAt: opened,
      recoveringSince: null,
      closeAt: null,
      closedAt: null,
      flapCount: 0,
      flapStartedAt: null,
      occurrence: 1,
      href: "/problems/p-1",
    },
  ],
};

async function render({ environmentId }: { environmentId: string | undefined }) {
  const inputs: unknown[] = [];
  const view = await renderPlugin({
    ui: <HomeOpenProblems environmentId={environmentId} />,
    as: userPersona({ rules: [] }),
    apis: [
      mockApi(ProblemsApi, {
        listProblems: async (input) => {
          inputs.push(input);
          return page;
        },
      }),
    ],
  });
  return { view, inputs };
}

describe("Home open problems", () => {
  it("lists open problems not about a system, with a link to all problems", async () => {
    const { view, inputs } = await render({ environmentId: undefined });
    expect(await view.findByText("Background jobs are falling behind")).toBeTruthy();
    expect(view.getByRole("heading", { name: "Open problems" })).toBeTruthy();
    expect(view.getByRole("link", { name: "All problems" }).getAttribute("href")).toBe("/problems");
    expect(inputs[0]).toMatchObject({ limit: HOME_PROBLEMS_LIMIT });
    expect(inputs[0]).not.toHaveProperty("environmentId");
  });

  it("follows the top bar's environment", async () => {
    const { view, inputs } = await render({ environmentId: "prod" });
    await view.findByText("Background jobs are falling behind");
    expect(inputs[0]).toMatchObject({ environmentId: "prod" });
  });
});
