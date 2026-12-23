import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import {
  cleanup,
  guestPersona,
  mockApi,
  provideApi,
  renderPlugin,
  userPersona,
} from "@checkstack/test-utils-frontend";
import { authApiRef, defaultAuthApi } from "@checkstack/auth-frontend/api";
import { filterReadableExtensions } from "@checkstack/frontend-api";
import {
  CatalogApi,
  catalogAccess,
  type System,
} from "@checkstack/catalog-common";
import { sloAccess } from "@checkstack/slo-common";
import { SloApi } from "./api";
import sloPlugin from "./index";
import { SystemSloPanel } from "./components/SystemSloPanel";
import { MilestoneFeed } from "./components/MilestoneFeed";
import { SlosPage } from "./pages/SlosPage";

afterEach(() => cleanup());

const system: System = {
  id: "9645b47a-9dce-47d3-9313-4c36e7913509",
  name: "Checkout",
  description: null,
  metadata: null,
  createdAt: new Date("2026-01-01T00:00:00Z"),
  updatedAt: new Date("2026-01-01T00:00:00Z"),
};

// System-hub reads are delegated to the system (`instanceAccess: parent`):
// the backend also needs read on the system, so the reader holds both.
const SYSTEM_READ = catalogAccess.system.read.qualifiedId;
const reader = () =>
  userPersona({ rules: [sloAccess.slo.read.qualifiedId, SYSTEM_READ] });
const nobody = () => userPersona({ rules: [] });

const failing = () =>
  mockApi(SloApi, {
    getObjectivesForSystem: async () => {
      throw new Error("backend down");
    },
    listObjectives: async () => {
      throw new Error("backend down");
    },
    getRecentMilestones: async () => {
      throw new Error("backend down");
    },
  });

const empty = () =>
  mockApi(SloApi, {
    getObjectivesForSystem: async () => [],
    listObjectives: async () => ({ objectives: [] }),
    getRecentMilestones: async () => ({ milestones: [] }),
  });

const catalog = () =>
  mockApi(CatalogApi, { listSystems: async () => ({ systems: [system] }) });

/** The page's shell bits (follow button, tips) read the session. */
const session = provideApi(authApiRef, {
  ...defaultAuthApi,
  useSession: () => ({ isPending: false, data: undefined }),
});

const settle = () => new Promise((resolve) => setTimeout(resolve, 50));

const sloCalls = (calls: { pluginId: string }[]) =>
  calls.filter((call) => call.pluginId === SloApi.pluginId).length;

describe("SLO system hub panel", () => {
  it("shows a failed read as an error, never as an empty panel", async () => {
    const view = await renderPlugin({
      ui: <SystemSloPanel system={system} />,
      as: reader(),
      apis: [failing()],
    });
    expect(await view.findByText("Could not load the SLOs.")).toBeTruthy();
  });

  it("renders nothing and calls nothing for a caller who may not read SLOs", async () => {
    for (const as of [nobody(), guestPersona()]) {
      const view = await renderPlugin({
        ui: <SystemSloPanel system={system} />,
        as,
        apis: [empty()],
      });
      await settle();
      expect(view.container.textContent).toBe("");
      expect(sloCalls(view.calls)).toBe(0);
      cleanup();
    }
  });

  it("drops the SLO hub contributions for a caller who may not read SLOs", () => {
    const ids = ["slo.system-tab.slos", "slo.system-overview.objectives"];
    const contributions = (sloPlugin.extensions ?? []).filter((extension) =>
      ids.includes(extension.id),
    );
    expect(contributions.map((extension) => extension.id).toSorted()).toEqual(
      ids.toSorted(),
    );
    expect(
      filterReadableExtensions({ extensions: contributions, principal: nobody().principal }),
    ).toEqual([]);
    expect(
      filterReadableExtensions({ extensions: contributions, principal: reader().principal })
        .length,
    ).toBe(2);
  });
});

describe("SLOs list page", () => {
  it("shows a failed read as an error, never as 'No SLOs yet'", async () => {
    const view = await renderPlugin({
      ui: <SlosPage />,
      as: reader(),
      apis: [failing(), catalog()],
      overrides: [session],
    });
    expect(await view.findByText("Could not load the SLOs.")).toBeTruthy();
    expect(view.queryByText("No SLOs yet")).toBeNull();
  });

  it("shows the empty state for a ready empty list", async () => {
    const view = await renderPlugin({
      ui: <SlosPage />,
      as: reader(),
      apis: [empty(), catalog()],
      overrides: [session],
    });
    expect(await view.findByText("No SLOs yet")).toBeTruthy();
  });
});

describe("Milestone feed", () => {
  it("shows a failed read as an error, never as 'No milestones achieved yet'", async () => {
    const view = await renderPlugin({
      ui: <MilestoneFeed />,
      as: reader(),
      apis: [failing()],
    });
    expect(await view.findByText("Could not load the milestones.")).toBeTruthy();
    expect(view.queryByText("No milestones achieved yet")).toBeNull();
  });

  it("renders nothing and calls nothing for a caller who may not read SLOs", async () => {
    const view = await renderPlugin({
      ui: <MilestoneFeed />,
      as: nobody(),
      apis: [empty()],
    });
    await settle();
    expect(view.container.textContent).toBe("");
    expect(sloCalls(view.calls)).toBe(0);
  });
});
