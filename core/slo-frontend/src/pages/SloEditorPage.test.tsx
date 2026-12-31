import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import {
  act,
  cleanup,
  waitFor,
  mockApi,
  provideApi,
  renderPlugin,
} from "@checkstack/test-utils-frontend";
import { authApiRef, defaultAuthApi } from "@checkstack/auth-frontend/api";
import { CatalogApi, type System } from "@checkstack/catalog-common";
import {
  sloRoutes,
  type SloObjective,
  type SloStatus,
} from "@checkstack/slo-common";
import { GitOpsApi, type Provenance } from "@checkstack/gitops-common";
import { SloApi } from "../api";
import sloPlugin from "../index";

afterEach(() => cleanup());


const SYSTEM_ID = "9645b47a-9dce-47d3-9313-4c36e7913509";
const SLO_ID = "5b1f6a63-08a4-4d4f-9f0e-2a3c1b7c9d10";

const system: System = {
  id: SYSTEM_ID,
  name: "Checkout",
  description: null,
  metadata: null,
  createdAt: new Date("2026-01-01T00:00:00Z"),
  updatedAt: new Date("2026-01-01T00:00:00Z"),
};

const objective: SloObjective = {
  id: SLO_ID,
  systemId: SYSTEM_ID,
  healthCheckConfigurationId: null,
  target: 99.9,
  windowDays: 30,
  dependencyExclusion: "strict",
  excludedDependencyIds: [],
  excludeMaintenanceWindows: false,
  burnRateThresholds: { warningPercent: 50, criticalPercent: 80, fastBurnMultiplier: 5 },
  createdAt: new Date("2026-01-01T00:00:00Z"),
  updatedAt: new Date("2026-01-01T00:00:00Z"),
};

const status: SloStatus = {
  objectiveId: SLO_ID,
  systemId: SYSTEM_ID,
  target: 99.9,
  windowDays: 30,
  healthCheckConfigurationId: null,
  healthCheckConfigurationName: null,
  currentAvailability: 100,
  strictAvailability: 100,
  errorBudgetTotalMinutes: 43.2,
  errorBudgetConsumedMinutes: 0,
  errorBudgetConsumedStrictMinutes: 0,
  errorBudgetRemainingMinutes: 43.2,
  errorBudgetRemainingPercent: 100,
  burnRate: null,
  dependencyExclusion: "strict",
  isBreaching: false,
  hasOpenDowntime: false,
  attribution: [],
};

const session = provideApi(authApiRef, {
  ...defaultAuthApi,
  useSession: () => ({ isPending: false, data: undefined }),
});

function apis({
  created,
  updated,
}: {
  created?: unknown[];
  updated?: unknown[];
} = {}) {
  return [
    mockApi(SloApi, {
      getObjective: async () => ({ objective, status }),
      createObjective: async (input) => {
        created?.push(input);
        return { ...objective, id: "11111111-2222-4333-8444-555555555555" };
      },
      updateObjective: async (input) => {
        updated?.push(input);
        return objective;
      },
    }),
    mockApi(CatalogApi, { listSystems: async () => ({ systems: [system] }) }),
  ];
}

describe("SLO editor page", () => {
  it("renders the create editor with its sections in decision order", async () => {
    const view = await renderPlugin({
      plugin: sloPlugin,
      route: sloRoutes.routes.create,
      overrides: [session],
      apis: apis(),
    });
    expect(await view.findByRole("heading", { name: "New SLO", level: 1 })).toBeTruthy();
    const headings = view
      .getAllByRole("heading", { level: 2 })
      .map((heading) => heading.textContent);
    expect(headings).toEqual(["What to measure", "Target", "Allowed downtime", "Ownership"]);
    // The target preview states what the default target allows.
    expect(
      view.getAllByText(/about 43 minutes of downtime allowed/).length,
    ).toBeGreaterThan(0);
  });

  it("a missing system blocks the save: Save names it and does not call the API", async () => {
    const created: unknown[] = [];
    const view = await renderPlugin({
      plugin: sloPlugin,
      route: sloRoutes.routes.create,
      overrides: [session],
      apis: apis({ created }),
    });
    const save = await view.findByRole("button", { name: "Create SLO" });
    await act(async () => {
      save.click();
    });
    // Listed as a blocker in the save bar (a jump link) and inline under the field.
    expect(view.getByRole("button", { name: "Choose a system" })).toBeTruthy();
    expect(view.getAllByText(/^Choose a system\.?$/).length).toBeGreaterThan(1);
    expect(created).toEqual([]);
  });

  it("creates the SLO for the preselected system and leaves the editor", async () => {
    const created: unknown[] = [];
    const view = await renderPlugin({
      plugin: sloPlugin,
      route: sloRoutes.routes.create,
      search: `system=${SYSTEM_ID}`,
      overrides: [session],
      apis: apis({ created }),
    });
    const save = await view.findByRole("button", { name: "Create SLO" });
    await act(async () => {
      save.click();
    });
    await waitFor(() => expect(created).toHaveLength(1));
    expect(created[0]).toMatchObject({ systemId: SYSTEM_ID, target: 99.9, windowDays: 30 });
    // Navigated to the new SLO (the test router renders nothing there).
    await waitFor(() =>
      expect(view.queryByRole("heading", { name: "New SLO", level: 1 })).toBeNull(),
    );
  });

  it("shows an SLO from a Git repository without a way to change it", async () => {
    const provenance: Provenance = {
      id: "prov-1",
      apiVersion: "checkstack.dev/v1",
      namespace: "checkstack.dev",
      kind: "SLO",
      entityName: "checkout",
      entityId: SLO_ID,
      providerId: "provider-1",
      repository: "acme/infra",
      filePath: "slos/checkout.yaml",
      sourceUrl: null,
      lastSyncHash: "abc",
      status: "synced",
      errorMessage: null,
      warnings: [],
      lastSyncedAt: new Date(0),
      createdAt: new Date(0),
    };
    const view = await renderPlugin({
      plugin: sloPlugin,
      route: sloRoutes.routes.edit,
      routeParams: { sloId: SLO_ID },
      overrides: [session],
      apis: [...apis(), mockApi(GitOpsApi, { getProvenance: async () => provenance })],
    });
    expect(await view.findByText(/slos\/checkout.yaml/)).toBeTruthy();
    expect(view.container.querySelector("fieldset:disabled #slo-target")).toBeTruthy();
    expect(view.queryByRole("button", { name: /No changes|Save changes/ })).toBeNull();
  });

  it("edits an existing SLO: the scope is read-only and Save sends the change", async () => {
    const updated: unknown[] = [];
    const view = await renderPlugin({
      plugin: sloPlugin,
      route: sloRoutes.routes.edit,
      routeParams: { sloId: SLO_ID },
      overrides: [session],
      apis: apis({ updated }),
    });
    expect(await view.findByRole("heading", { name: /Checkout/, level: 1 })).toBeTruthy();
    expect(view.getByText("Overall availability")).toBeTruthy();
    expect(view.queryByRole("heading", { name: "Ownership" })).toBeNull();
    // Nothing changed yet.
    expect(view.getByRole("button", { name: "No changes" })).toBeTruthy();

    const target = view.container.querySelector<HTMLInputElement>("#slo-target");
    expect(target?.value).toBe("99.9");
    // Pick the 7-day window preset.
    await act(async () => {
      view.getByRole("button", { name: "7 days" }).click();
    });
    await act(async () => {
      view.getByRole("button", { name: "Save changes" }).click();
    });
    await waitFor(() => expect(updated).toHaveLength(1));
    expect(updated[0]).toMatchObject({ id: SLO_ID, target: 99.9, windowDays: 7 });
  });
});
