import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import {
  cleanup,
  guestPersona,
  mockApi,
  renderPlugin,
  userPersona,
} from "@checkstack/test-utils-frontend";
import { filterReadableExtensions } from "@checkstack/frontend-api";
import { CatalogApi, catalogAccess } from "@checkstack/catalog-common";
import {
  MaintenanceApi,
  maintenanceAccess,
  type MaintenanceWithSystems,
} from "@checkstack/maintenance-common";
import { ProblemsApi } from "@checkstack/problems-common";
import { TriageApi } from "@checkstack/triage-common";
import { sloAccess } from "@checkstack/slo-common";
import { SloApi } from "../api";
import sloPlugin from "../index";
import { HomeReliabilitySection } from "./HomeReliabilitySection";

afterEach(() => cleanup());

const minutesFromNow = (minutes: number) => new Date(Date.now() + minutes * 60_000);

const objective = ({
  id,
  systemId,
  remaining,
  burn = 1.4,
  breaching = false,
}: {
  id: string;
  systemId: string;
  remaining: number;
  burn?: number;
  breaching?: boolean;
}) => ({
  objective: {
    id,
    systemId,
    healthCheckConfigurationId: null,
    target: 99.9,
    windowDays: 28,
    dependencyExclusion: "strict" as const,
    excludeMaintenanceWindows: false,
    burnRateThresholds: { warningPercent: 50, criticalPercent: 80, fastBurnMultiplier: 2 },
    createdAt: new Date(),
    updatedAt: new Date(),
  },
  status: {
    objectiveId: id,
    systemId,
    target: 99.9,
    windowDays: 28,
    healthCheckConfigurationId: null,
    healthCheckConfigurationName: null,
    currentAvailability: 99.5,
    strictAvailability: 99.5,
    errorBudgetTotalMinutes: 100,
    errorBudgetConsumedMinutes: 100 - remaining,
    errorBudgetConsumedStrictMinutes: 100 - remaining,
    errorBudgetRemainingMinutes: remaining,
    errorBudgetRemainingPercent: remaining,
    burnRate: burn,
    dependencyExclusion: "strict" as const,
    isBreaching: breaching,
    hasOpenDowntime: false,
    attribution: [],
  },
});

const system = (id: string, name: string) => ({
  id,
  name,
  description: null,
  metadata: null,
  createdAt: new Date(),
  updatedAt: new Date(),
});

const reader = () =>
  userPersona({
    rules: [
      sloAccess.slo.read.qualifiedId,
      catalogAccess.system.read.qualifiedId,
      maintenanceAccess.maintenance.read.qualifiedId,
    ],
  });

type Overrides = {
  objectives?: ReturnType<typeof objective>[] | "fail";
  recurring?: { key: string; title: string; opens: number; lastOpenedAt: string; href: string }[] | "fail";
  windows?: Record<string, MaintenanceWithSystems[]>;
  systemIds?: string[];
};

const apis = ({ objectives = [], recurring = [], windows = {}, systemIds = ["s1", "s2"] }: Overrides = {}) => [
  mockApi(TriageApi, {
    getHomePreferences: async () => ({ scope: "teams", hiddenSections: [], lastVisitAt: null, saved: true }),
    getScopeSystemIds: async () => ({ systemIds }),
  }),
  mockApi(SloApi, {
    listObjectives: async () => {
      if (objectives === "fail") throw new Error("backend down");
      return { objectives };
    },
  }),
  mockApi(CatalogApi, { listSystems: async () => ({ systems: [system("s1", "checkout"), system("s2", "api")] }) }),
  mockApi(ProblemsApi, {
    listRecurringProblems: async () => {
      if (recurring === "fail") throw new Error("backend down");
      return { items: recurring };
    },
  }),
  mockApi(MaintenanceApi, { getMaintenanceWindowsForRange: async () => ({ maintenances: windows }) }),
];

const settle = () => new Promise((resolve) => setTimeout(resolve, 80));
const mount = ({ collapsed = false } = {}) => (
  <div data-testid="host">
    <HomeReliabilitySection collapsed={collapsed} setCollapsed={() => {}} />
  </div>
);

describe("Home reliability section", () => {
  it("lists SLOs by remaining budget, recurring problems and next maintenance", async () => {
    const view = await renderPlugin({
      ui: mount(),
      as: reader(),
      apis: apis({
        objectives: [
          objective({ id: "o1", systemId: "s1", remaining: 80, burn: 0.5 }),
          objective({ id: "o2", systemId: "s2", remaining: 12, burn: 2.4, breaching: true }),
        ],
        recurring: [
          { key: "k", title: "checkout-db latency", opens: 5, lastOpenedAt: new Date().toISOString(), href: "/problems/p9" },
        ],
        windows: {
          s1: [
            {
              id: "m1",
              title: "Database upgrade",
              description: undefined,
              suppressNotifications: false,
              status: "scheduled" as const,
              startAt: minutesFromNow(125),
              endAt: minutesFromNow(185),
              createdAt: new Date(),
              updatedAt: new Date(),
              systemIds: ["s1"],
            },
          ],
        },
      }),
    });
    await view.findByText("Opened 5x · checkout-db latency");
    // Rendered through the shared Home section frame.
    expect(view.container.querySelector('[data-section-frame="card"]')).not.toBeNull();
    const rows = view.getAllByRole("listitem").map((li) => li.textContent ?? "");
    expect(rows[0]).toContain("api");
    expect(rows[0]).toContain("12%");
    expect(rows[1]).toContain("checkout");
    expect(view.getByText("Database upgrade")).toBeTruthy();
    expect(view.getByText("in 2 h")).toBeTruthy();
    // The burn rate reads as words, never as an arrow and a bare number.
    expect(view.getByText("2.4x too fast")).toBeTruthy();
    expect(view.getByText("Within pace")).toBeTruthy();
    expect(view.getByText("checkout").closest("a")?.getAttribute("href")).toBe("/slos/o1");
  });

  it("gives the name its own line on a phone, and the figures fixed columns below it (AI-16)", async () => {
    const view = await renderPlugin({
      ui: mount(),
      as: reader(),
      apis: apis({ objectives: [objective({ id: "o1", systemId: "s1", remaining: 80 })] }),
    });
    const name = await view.findByTitle("checkout");
    const line = name.parentElement;
    expect(line?.className).toContain("grid-cols-1");
    expect(line?.className).toContain("sm:grid-cols-[minmax(0,1fr)_auto]");
    expect(name.className).toContain("truncate");
    expect(name.contains(view.getByText("80%"))).toBe(false);
    expect(view.getByRole("img", { name: "80% of the allowed downtime left" })).toBeTruthy();
  });

  it("collapses to 'Reliability: 1 SLO at risk · 1 recurring'", async () => {
    const view = await renderPlugin({
      ui: mount({ collapsed: true }),
      as: reader(),
      apis: apis({
        objectives: [objective({ id: "o2", systemId: "s2", remaining: 12, breaching: true })],
        recurring: [{ key: "k", title: "x", opens: 3, lastOpenedAt: new Date().toISOString(), href: "/p" }],
      }),
    });
    await view.findByText("1 SLO at risk · 1 recurring");
    expect(view.getByText("Reliability")).toBeTruthy();
  });

  it("offers New SLO to someone who may create one when there are none, and nothing otherwise", async () => {
    // The default persona is an admin: it may create SLOs.
    const admin = await renderPlugin({ ui: mount(), apis: apis({ objectives: [] }) });
    await admin.findByText("No SLOs on your systems yet");
    expect(admin.getByText("New SLO").closest("a")?.getAttribute("href")).toBe("/slos/new");
    cleanup();
    // A reader without the create rule has nothing to act on: no section.
    const plain = await renderPlugin({ ui: mount(), as: reader(), apis: apis({ objectives: [] }) });
    await settle();
    expect(plain.getByTestId("host").textContent).toBe("");
  });

  it("says which part could not load, never an empty part", async () => {
    const view = await renderPlugin({
      ui: mount(),
      as: reader(),
      apis: apis({
        objectives: "fail",
        recurring: [{ key: "k", title: "checkout-db latency", opens: 4, lastOpenedAt: new Date().toISOString(), href: "/p" }],
      }),
    });
    await view.findByText(/^Could not load the SLOs\./);
    expect(view.getByText("Try again")).toBeTruthy();
    expect(view.getByText("Opened 4x · checkout-db latency")).toBeTruthy();
  });

  it("renders nothing when no system is in view or nothing is to say", async () => {
    const none = await renderPlugin({ ui: mount(), as: reader(), apis: apis({ systemIds: [] }) });
    await settle();
    expect(none.getByTestId("host").textContent).toBe("");
    cleanup();
    const quiet = await renderPlugin({ ui: mount(), as: reader(), apis: apis({}) });
    await settle();
    expect(quiet.getByTestId("host").textContent).toBe("");
  });

  it("makes no SLO read for a guest and drops the section for a caller who may not read SLOs", async () => {
    const guest = await renderPlugin({ ui: mount(), as: guestPersona(), apis: apis({ objectives: [objective({ id: "o", systemId: "s1", remaining: 5 })] }) });
    await settle();
    expect(guest.getByTestId("host").textContent).toBe("");
    expect(guest.calls.filter((call) => call.pluginId === SloApi.pluginId)).toHaveLength(0);

    const extension = (sloPlugin.extensions ?? []).find((e) => e.id.endsWith("home-reliability"));
    expect(extension?.metadata).toMatchObject({ band: "lower", title: "Reliability", hideable: true });
    expect(
      filterReadableExtensions({ extensions: extension ? [extension] : [], principal: userPersona({ rules: [] }).principal }),
    ).toEqual([]);
  });
});
