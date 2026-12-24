import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import {
  adminPersona,
  cleanup,
  expectNoDuplicateActions,
  mockApi,
  renderPlugin,
} from "@checkstack/test-utils-frontend";
import { CatalogApi } from "@checkstack/catalog-common";
import { SloApi } from "../api";
import { SlosPage } from "./SlosPage";

afterEach(() => cleanup());

describe("SlosPage with no SLOs", () => {
  it("offers New SLO ONCE", async () => {
    const view = await renderPlugin({
      ui: <SlosPage />,
      as: adminPersona(),
      apis: [
        mockApi(SloApi, { listObjectives: async () => ({ objectives: [] }) }),
        mockApi(CatalogApi, { listSystems: async () => ({ systems: [] }) }),
      ],
    });
    await view.findByText("No SLOs yet");
    expect(view.getAllByRole("button", { name: /New SLO/ })).toHaveLength(1);
    expectNoDuplicateActions(view.container);
  });
});

describe("SlosPage on a phone", () => {
  it("prints how much downtime is left next to the bar of a missed SLO", async () => {
    const now = new Date();
    const objective = {
      id: "slo-1",
      systemId: "sys-1",
      target: 99.9,
      windowDays: 30,
      healthCheckConfigurationId: "hc-1",
      dependencyExclusion: "strict",
      excludedDependencyIds: [],
      excludeMaintenanceWindows: false,
      burnRateThresholds: { warningPercent: 50, criticalPercent: 80, fastBurnMultiplier: 10 },
      createdAt: now,
      updatedAt: now,
    };
    const status = {
      objectiveId: "slo-1",
      systemId: "sys-1",
      target: 99.9,
      windowDays: 30,
      healthCheckConfigurationId: "hc-1",
      healthCheckConfigurationName: "Checkout API health",
      currentAvailability: 99.5,
      strictAvailability: 99.5,
      errorBudgetTotalMinutes: 43.2,
      errorBudgetConsumedMinutes: 216,
      errorBudgetConsumedStrictMinutes: 216,
      errorBudgetRemainingMinutes: 0,
      errorBudgetRemainingPercent: -400,
      burnRate: 5,
      dependencyExclusion: "strict",
      isBreaching: true,
      hasOpenDowntime: false,
      attribution: [],
    };
    const original = globalThis.matchMedia;
    // Narrow screen: every `min-width` query fails, so the table draws cards.
    globalThis.matchMedia = ((query: string) => ({
      matches: query.includes("max-width"),
      media: query,
      onchange: null,
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {},
      dispatchEvent: () => false,
    })) as typeof globalThis.matchMedia;
    try {
      const view = await renderPlugin({
        ui: <SlosPage />,
        as: adminPersona(),
        apis: [
          mockApi(SloApi, {
            listObjectives: async () => ({ objectives: [{ objective, status }] }) as never,
            getRecentMilestones: async () => ({ milestones: [] }) as never,
          }),
          mockApi(CatalogApi, {
            listSystems: async () => ({ systems: [{ id: "sys-1", name: "checkout-api" }] }) as never,
          }),
        ],
      });
      expect((await view.findAllByText("0% left")).length).toBeGreaterThan(0);
      // The bar draws the number that stands next to it.
      expect(view.getAllByLabelText("Downtime left: 0%").length).toBeGreaterThan(0);
    } finally {
      globalThis.matchMedia = original;
    }
  });
});
