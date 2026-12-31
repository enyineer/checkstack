import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import { fireEvent } from "@testing-library/react";
import {
  cleanup,
  mockApi,
  renderPlugin,
} from "@checkstack/test-utils-frontend";
import { CatalogApi } from "@checkstack/catalog-common";
import { AuthApi } from "@checkstack/auth-common";
import { oncallRoutes, type ScheduleDetail } from "@checkstack/oncall-common";
import { OncallApi } from "../api";
import oncallPlugin from "../index";

afterEach(() => cleanup());

const now = new Date();
const mirrored: ScheduleDetail = {
  id: "sched-ext",
  name: "Prod rota",
  description: null,
  timeZone: "UTC",
  providerId: "oncall-goalert.goalert",
  providerConfigRef: "conn-1",
  externalScheduleId: "g-sched",
  createdAt: now,
  updatedAt: now,
  overrides: [],
  people: [],
  layers: [],
};

const enrichment = [
  mockApi(CatalogApi, {
    listSystems: async () => ({ systems: [] }),
    listGroups: async () => [],
  }),
  mockApi(AuthApi, { getTeams: async () => [] }),
];

const NATIVE_INFO = {
  id: "oncall.native",
  kind: "builtin" as const,
  label: "Checkstack",
  capabilities: { shifts: true, alerts: false },
};
const GOALERT_INFO = {
  id: "oncall-goalert.goalert",
  kind: "external" as const,
  label: "GoAlert",
  capabilities: { shifts: true, alerts: true },
};
const PROVIDERS = [NATIVE_INFO, GOALERT_INFO];

const baseApi = {
  getSchedule: async () => mirrored,
  listAttachmentsForSchedule: async () => [],
  listPolicies: async () => [],
  whoIsOnCallForSchedules: async () => ({ schedules: {} }),
  listShifts: async () => ({ final: [], layers: [] }),
  listScheduleProviders: async () => PROVIDERS,
};

describe("schedule editor: schedule from another tools", () => {
  it("lists the people, marks the unmapped ones and how the others matched", async () => {
    const view = await renderPlugin({
      plugin: oncallPlugin,
      route: oncallRoutes.routes.scheduleEdit,
      routeParams: { scheduleId: "sched-ext" },
      apis: [
        mockApi(OncallApi, {
          ...baseApi,
          listExternalPeople: async () => [
            {
              externalId: "g3",
              name: "Cleo Cole",
              email: "cleo@x.test",
              userId: null,
              userName: null,
              source: null,
            },
            {
              externalId: "g1",
              name: "Alice Anders",
              email: "alice@x.test",
              userId: "u1",
              userName: "Alice",
              source: "email",
            },
            {
              externalId: "g2",
              name: "Bob Brown",
              email: "bob@x.test",
              userId: "u2",
              userName: "Bobby",
              source: "manual",
            },
          ],
        }),
        ...enrichment,
      ],
    });
    expect(
      await view.findByRole("heading", { name: "People", level: 2 }),
    ).toBeTruthy();
    // A schedule from another tool has no layers or overrides here.
    expect(
      view.queryByRole("heading", { name: "Layers", level: 2 }),
    ).toBeNull();
    expect(
      view.queryByRole("heading", { name: "Overrides", level: 2 }),
    ).toBeNull();
    expect(await view.findByText("Cleo Cole")).toBeTruthy();
    expect(view.container.textContent).toContain("No Checkstack user: cannot be alerted");
    expect(view.container.textContent).toContain(
      "Alice (matched by verified email)",
    );
    expect(view.container.textContent).toContain("Bobby (chosen by hand)");
    expect(view.container.textContent).toContain(
      "1 of 3 people have no Checkstack user yet and cannot be alerted.",
    );
  });

  it("shows a provider failure instead of an empty list", async () => {
    const view = await renderPlugin({
      plugin: oncallPlugin,
      route: oncallRoutes.routes.scheduleEdit,
      routeParams: { scheduleId: "sched-ext" },
      apis: [
        mockApi(OncallApi, {
          ...baseApi,
          listExternalPeople: async () => {
            throw new Error("GoAlert rejected the API key (HTTP 401).");
          },
        }),
        ...enrichment,
      ],
    });
    expect(
      await view.findByText(/rejected the API key/, {}, { timeout: 3000 }),
    ).toBeTruthy();
  });
});

describe("schedule editor: new schedule from another tool", () => {
  it("offers the external provider; picking it asks for a connection and points to Integrations when there is none", async () => {
    const view = await renderPlugin({
      plugin: oncallPlugin,
      route: oncallRoutes.routes.scheduleCreate,
      apis: [
        mockApi(OncallApi, {
          ...baseApi,
          listProviderConnections: async () => [],
        }),
        ...enrichment,
      ],
    });
    expect(
      await view.findByRole("heading", { name: "Source", level: 2 }),
    ).toBeTruthy();
    fireEvent.click(
      await view.findByRole("radio", { name: "Read from GoAlert" }),
    );
    expect(
      await view.findByText(/There is no GoAlert connection yet/),
    ).toBeTruthy();
    // The rotation is the provider's: no layer editor.
    expect(
      view.queryByRole("heading", { name: "Layers", level: 2 }),
    ).toBeNull();
    // Saving without a connection is refused with the reason.
    const buttons = view.getAllByRole("button", { name: "Create on-call schedule" });
    fireEvent.click(buttons[buttons.length - 1]!);
    expect(
      (await view.findAllByText("Choose the GoAlert connection to read from."))
        .length,
    ).toBeGreaterThan(0);
    expect(view.calls.filter((c) => c.procedure === "createSchedule")).toEqual(
      [],
    );
  });

  it("does not show the Source section when only native schedules exist", async () => {
    const view = await renderPlugin({
      plugin: oncallPlugin,
      route: oncallRoutes.routes.scheduleCreate,
      apis: [
        mockApi(OncallApi, {
          ...baseApi,
          listScheduleProviders: async () => [NATIVE_INFO],
        }),
        ...enrichment,
      ],
    });
    await view.findByRole("heading", {
      name: "New on-call schedule",
      level: 1,
    });
    expect(
      view.queryByRole("heading", { name: "Source", level: 2 }),
    ).toBeNull();
  });
});

describe("schedule editor: editing the source of a schedule from another tool", () => {
  const apis = () => [
    mockApi(OncallApi, {
      ...baseApi,
      listExternalPeople: async () => [],
      listProviderConnections: async () => [
        { id: "conn-1", name: "Prod GoAlert" },
        { id: "conn-2", name: "Staging GoAlert" },
      ],
      listProviderSchedules: async () => [
        {
          id: "g-sched",
          name: "Platform",
          description: null,
          timeZone: null,
          url: null,
        },
      ],
      updateSchedule: async () => ({ id: "sched-ext" }),
    }),
    ...enrichment,
  ];

  it("offers the Source section, may move to another connection, never to a built-in rotation", async () => {
    const view = await renderPlugin({
      plugin: oncallPlugin,
      route: oncallRoutes.routes.scheduleEdit,
      routeParams: { scheduleId: "sched-ext" },
      apis: apis(),
    });
    expect(
      await view.findByRole("heading", { name: "Source", level: 2 }),
    ).toBeTruthy();
    expect(
      view.getByRole("combobox", { name: "GoAlert connection" }),
    ).toBeTruthy();
    expect(view.queryByRole("button", { name: "Build it here" })).toBeNull();
    expect(view.getByRole("radio", { name: "Read from GoAlert" })).toBeTruthy();
  });

  it("saving a rename does not resend the provider fields", async () => {
    const view = await renderPlugin({
      plugin: oncallPlugin,
      route: oncallRoutes.routes.scheduleEdit,
      routeParams: { scheduleId: "sched-ext" },
      apis: apis(),
    });
    await view.findByRole("heading", { name: "Source", level: 2 });
    const name = view.container.querySelector("#oc-name") as HTMLInputElement;
    fireEvent.focusIn(name);
    fireEvent.change(name, { target: { value: "Prod rota 2" } });
    fireEvent.keyUp(name);
    fireEvent.click(view.getByRole("button", { name: "Save changes" }));
    await new Promise((resolve) => setTimeout(resolve, 50));
    const [call] = view.calls.filter(
      (c) => c.procedure === "updateSchedule",
    ) as unknown as {
      input: Record<string, unknown>;
    }[];
    expect(call?.input).toMatchObject({ id: "sched-ext", name: "Prod rota 2" });
    expect(call?.input).not.toHaveProperty("providerId");
    expect(call?.input).not.toHaveProperty("providerConfigRef");
  });
});
