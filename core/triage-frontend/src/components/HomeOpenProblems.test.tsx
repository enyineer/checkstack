import { testPluginMetadata } from "@checkstack/common";
import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import {
  cleanup,
  type Persona,
  guestPersona,
  mockApi,
  renderPlugin,
  userPersona,
} from "@checkstack/test-utils-frontend";

afterEach(() => cleanup());
import { ProblemsApi, type ProblemPage } from "@checkstack/problems-common";
import { triageAccess } from "@checkstack/triage-common";
import {
  HomeTopSlot,
  createFrontendPlugin,
  createSlotExtension,
  filterReadableExtensions,
} from "@checkstack/frontend-api";
import { hostPluginRegistry } from "@checkstack/frontend-api/host";
import { triagePlugin } from "../index";
import { HOME_PROBLEMS_LIMIT, HomeOpenProblems, HomeOpenProblemsSection } from "./HomeOpenProblems";

const opened = new Date("2026-01-01T10:00:00Z");

const page: ProblemPage = {
  total: 1,
  problems: [
    {
      id: "p-1",
      kindId: "queue.lag",
      kindLabel: "Jobs start late",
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

describe("Home open problems section (no triage rule)", () => {
  const problemsApi = () => mockApi(ProblemsApi, { listProblems: async () => page });

  it("shows a caller without the triage rule the problems they can read", async () => {
    const view = await renderPlugin({
      ui: <HomeOpenProblemsSection />,
      as: userPersona({ rules: [] }),
      apis: [problemsApi()],
    });
    expect(await view.findByText("Background jobs are falling behind")).toBeTruthy();
    expect(view.getByRole("heading", { name: "Open problems" })).toBeTruthy();
    // Home's one h1 for a caller the queue (and its "Needs attention" title)
    // is hidden from, e.g. an anonymous guest.
    expect(view.getAllByRole("heading", { level: 1 }).map((h) => h.textContent)).toEqual(["Home"]);
  });

  // Smoke-test regression: the guest sign-in card (a HomeTopSlot filler)
  // rendered ABOVE this section's "Home" h1.
  it("renders Home's top cards under its title, never above it", async () => {
    hostPluginRegistry.register(
      createFrontendPlugin({
        metadata: testPluginMetadata({ pluginId: "home-top-test" }),
        extensions: [
          createSlotExtension(HomeTopSlot, {
            id: "home-top-test.card",
            component: () => <p>Sign in to see your systems</p>,
          }),
        ],
      }),
    );
    try {
      const view = await renderPlugin({
        ui: <HomeOpenProblemsSection />,
        as: userPersona({ rules: [] }),
        apis: [problemsApi()],
      });
      const card = await view.findByText("Sign in to see your systems");
      const [title] = view.getAllByRole("heading", { level: 1 });
      expect(title.textContent).toBe("Home");
      expect(
        title.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    } finally {
      hostPluginRegistry.reset();
    }
  });

  // A guest cannot read problems at all (listProblems is signed-in only): the
  // list showed "No open problems" to them, a false all-clear. The section
  // does not show up at all (Home's shell renders the title for them).
  it("does not show up for a guest, and never calls the list", async () => {
    let calls = 0;
    const view = await renderPlugin({
      ui: <HomeOpenProblemsSection />,
      as: guestPersona(),
      apis: [
        mockApi(ProblemsApi, {
          listProblems: async () => {
            calls++;
            return page;
          },
        }),
      ],
    });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(view.queryByRole("heading", { level: 1 })).toBeNull();
    expect(view.queryByRole("heading", { name: "Open problems" })).toBeNull();
    expect(view.queryByText(/No open problems/)).toBeNull();
    expect(calls).toBe(0);
  });

  it("declares the problems read, so Home drops the section for a guest", () => {
    const extensions = (triagePlugin.extensions ?? []).filter((extension) =>
      ["triage.home-open-problems", "triage.home-section"].includes(extension.id),
    );
    const visible = (persona: Persona) =>
      filterReadableExtensions({ extensions, principal: persona.principal }).map(
        (extension) => extension.id,
      );
    expect(visible(guestPersona())).toEqual([]);
    expect(visible(userPersona({ rules: [] }))).toEqual(["triage.home-open-problems"]);
    expect(visible(userPersona({ rules: [triageAccess.issues.qualifiedId] }))).toEqual([
      "triage.home-section",
      "triage.home-open-problems",
    ]);
  });

  it("never shows a failed read as an all-clear", async () => {
    const view = await renderPlugin({
      ui: <HomeOpenProblems environmentId={undefined} />,
      as: userPersona({ rules: [] }),
      apis: [
        mockApi(ProblemsApi, {
          listProblems: async () => {
            throw new Error("boom");
          },
        }),
      ],
    });
    expect(await view.findByText(/^Could not load the problems\./)).toBeTruthy();
    expect(view.queryByText(/No open problems/)).toBeNull();
  });

  it("renders nothing for a triage rule holder (the queue already lists them)", async () => {
    const view = await renderPlugin({
      ui: <HomeOpenProblemsSection />,
      as: userPersona({ rules: [triageAccess.issues.qualifiedId] }),
      apis: [problemsApi()],
    });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(view.queryByRole("heading", { name: "Open problems" })).toBeNull();
  });
});
