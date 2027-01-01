import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import {
  cleanup,
  mockApi,
  provideApi,
  renderPlugin,
  userPersona,
} from "@checkstack/test-utils-frontend";
import { authApiRef, defaultAuthApi } from "@checkstack/auth-frontend/api";
import { staticRead } from "@checkstack/frontend-api";
import {
  CatalogApi,
  catalogAccess,
  type System,
  type SystemSituation,
} from "@checkstack/catalog-common";
import { SystemsPage } from "./components/systems/SystemsPage";
import { SystemRail } from "./components/system-hub/SystemRail";
import { SystemSettingsTab } from "./components/system-hub/SystemSettingsTab";

afterEach(() => cleanup());

const system: System = {
  id: "sys-1",
  name: "Checkout",
  description: null,
  metadata: null,
  createdAt: new Date("2026-01-01T00:00:00Z"),
  updatedAt: new Date("2026-01-01T00:00:00Z"),
};

const settle = () => new Promise((resolve) => setTimeout(resolve, 50));

const catalogCalls = ({
  calls,
  procedure,
}: {
  calls: { pluginId: string; procedure: string }[];
  procedure: string;
}) =>
  calls.filter(
    (call) => call.pluginId === CatalogApi.pluginId && call.procedure === procedure,
  ).length;

const reader = () =>
  userPersona({ rules: [catalogAccess.system.read.qualifiedId] });
const nobody = () => userPersona({ rules: [] });

const backendDown = async (): Promise<never> => {
  throw new Error("backend down");
};

describe("Systems page", () => {
  it("shows a failed catalog read as an error, never as 'No systems yet'", async () => {
    const view = await renderPlugin({
      ui: <SystemsPage />,
      apis: [mockApi(CatalogApi, { getEntities: backendDown })],
    });
    expect(await view.findByText("Could not load the systems.")).toBeTruthy();
    expect(view.queryByText("No systems yet")).toBeNull();
  });

  it("shows the empty state for a ready empty catalog", async () => {
    const view = await renderPlugin({
      ui: <SystemsPage />,
      apis: [
        mockApi(CatalogApi, {
          getEntities: async () => ({ systems: [], groups: [] }),
        }),
      ],
    });
    expect(await view.findByText("No systems yet")).toBeTruthy();
  });

  it("never calls the catalog or claims it is empty for a caller who may not read it", async () => {
    const view = await renderPlugin({
      ui: <SystemsPage />,
      as: nobody(),
      apis: [
        mockApi(CatalogApi, {
          getEntities: async () => ({ systems: [], groups: [] }),
        }),
      ],
    });
    await settle();
    expect(view.queryByText("No systems yet")).toBeNull();
    expect(catalogCalls({ calls: view.calls, procedure: "getEntities" })).toBe(0);
  });
});

describe("System hub rail", () => {
  const loadingSituation = staticRead<SystemSituation>({ state: "loading" });

  it("shows a failed activity read as an error, never as 'No recent changes'", async () => {
    const view = await renderPlugin({
      ui: (
        <SystemRail
          system={system}
          situationRead={loadingSituation}
          now={new Date("2026-01-02T00:00:00Z")}
        />
      ),
      apis: [mockApi(CatalogApi, { getSystemActivity: backendDown })],
    });
    expect(
      await view.findByText(/^Could not load the recent changes\./),
    ).toBeTruthy();
    expect(view.queryByText("No recent changes")).toBeNull();
  });

  it("shows a failed situation as an error, never as 'Nothing depends on this system'", async () => {
    const view = await renderPlugin({
      ui: (
        <SystemRail
          system={system}
          situationRead={staticRead<SystemSituation>({
            state: "error",
            error: new Error("backend down"),
          })}
          now={new Date("2026-01-02T00:00:00Z")}
        />
      ),
      apis: [
        mockApi(CatalogApi, {
          getSystemActivity: async () => ({
            items: [],
            coverage: { checkedSources: [], inaccessibleSources: [], failedSources: [], sourceLabels: {} },
          }),
        }),
      ],
    });
    expect(
      await view.findByText(/^Could not load the systems that use this one\./),
    ).toBeTruthy();
    expect(view.queryByText("Nothing depends on this system")).toBeNull();
  });

  it("hides recent changes and calls nothing for a caller who may not read the system", async () => {
    const view = await renderPlugin({
      ui: (
        <SystemRail
          system={system}
          situationRead={staticRead<SystemSituation>({ state: "denied" })}
          now={new Date("2026-01-02T00:00:00Z")}
        />
      ),
      as: nobody(),
      apis: [
        mockApi(CatalogApi, {
          getSystemActivity: async () => ({
            items: [],
            coverage: { checkedSources: [], inaccessibleSources: [], failedSources: [], sourceLabels: {} },
          }),
        }),
      ],
    });
    await settle();
    expect(view.queryByText("Recent changes")).toBeNull();
    expect(view.queryByText("No recent changes")).toBeNull();
    expect(view.queryByText("Used by")).toBeNull();
    expect(
      catalogCalls({ calls: view.calls, procedure: "getSystemActivity" }),
    ).toBe(0);
  });
});

/** Signed out: the settings tab's Access section (team grants) stays out. */
const signedOut = provideApi(authApiRef, {
  ...defaultAuthApi,
  useSession: () => ({ isPending: false }),
});

describe("System hub settings tab", () => {
  it("shows failed reads as errors, never as 'No links' or 'Not part of any group'", async () => {
    const view = await renderPlugin({
      ui: (
        <SystemSettingsTab
          system={system}
          canManageSystem={false}
          isGitOpsLocked={false}
          lockBanner={undefined}
        />
      ),
      as: reader(),
      overrides: [signedOut],
      apis: [
        mockApi(CatalogApi, {
          listSystemContacts: backendDown,
          listSystemLinks: backendDown,
          listSystemGroups: backendDown,
        }),
      ],
    });
    expect(await view.findByText("Could not load the links.")).toBeTruthy();
    expect(await view.findByText("Could not load the groups.")).toBeTruthy();
    expect(view.queryByText("No links")).toBeNull();
    expect(view.queryByText("Not part of any group")).toBeNull();
    expect(view.queryByText("No contacts assigned")).toBeNull();
  });

  it("shows the 'none' lines only for ready empty lists", async () => {
    const view = await renderPlugin({
      ui: (
        <SystemSettingsTab
          system={system}
          canManageSystem={false}
          isGitOpsLocked={false}
          lockBanner={undefined}
        />
      ),
      as: reader(),
      overrides: [signedOut],
      apis: [
        mockApi(CatalogApi, {
          listSystemContacts: async () => [],
          listSystemLinks: async () => [],
          listSystemGroups: async () => [],
        }),
      ],
    });
    expect(await view.findByText("No links yet")).toBeTruthy();
    expect(await view.findByText("Not part of any group")).toBeTruthy();
  });
});
