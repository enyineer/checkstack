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
import { catalogAccess, type System } from "@checkstack/catalog-common";
import {
  oncallAccess,
  type OnCallResult,
  type ScheduleSummary,
} from "@checkstack/oncall-common";
import { OncallApi } from "./api";
import oncallPlugin from "./index";
import {
  GroupOnCallCell,
  SystemOnCallRailSection,
  TeamOnCallSection,
} from "./components/OnCallCard";
import { SchedulesPage } from "./pages/SchedulesPage";

afterEach(() => cleanup());

const system: System = {
  id: "9645b47a-9dce-47d3-9313-4c36e7913509",
  name: "Checkout",
  description: null,
  metadata: null,
  createdAt: new Date("2026-01-01T00:00:00Z"),
  updatedAt: new Date("2026-01-01T00:00:00Z"),
};

// The system reads delegate to the system (`instanceAccess: parent`): the
// reader holds the on-call rule and read on the system.
const reader = () =>
  userPersona({
    rules: [
      oncallAccess.schedule.read.qualifiedId,
      catalogAccess.system.read.qualifiedId,
    ],
  });
const nobody = () => userPersona({ rules: [] });

const attached: OnCallResult = {
  attached: true,
  source: { kind: "group", id: "g1", name: "Payments" },
  schedule: { id: "sched-1", name: "Platform rotation" },
  policy: null,
  at: new Date("2026-01-14T10:00:00Z"),
  current: [
    {
      user: { userId: "u1", name: "Alice" },
      start: new Date("2026-01-12T09:00:00Z"),
      end: new Date("2026-01-19T09:00:00Z"),
    },
  ],
  next: [
    {
      user: { userId: "u2", name: "Bob" },
      start: new Date("2026-01-19T09:00:00Z"),
      end: new Date("2026-01-26T09:00:00Z"),
    },
  ],
  escalation: [],
  repeatCount: 0,
  unknownReason: null,
};
const unattached: OnCallResult = {
  ...attached,
  attached: false,
  source: null,
  schedule: null,
  current: [],
  next: [],
};

const down = () => {
  throw new Error("backend down");
};
const failing = () =>
  mockApi(OncallApi, {
    whoIsOnCallForSystem: async () => down(),
    whoIsOnCallForTeam: async () => down(),
    whoIsOnCallForGroups: async () => down(),
    listSchedules: async () => down(),
  });

const session = provideApi(authApiRef, {
  ...defaultAuthApi,
  useSession: () => ({ isPending: false, data: undefined }),
});
const settle = () => new Promise((resolve) => setTimeout(resolve, 50));
const oncallCalls = (calls: { pluginId: string }[]) =>
  calls.filter((call) => call.pluginId === OncallApi.pluginId).length;

describe("system rail: On call", () => {
  it("shows who is on call now, who is next and where the answer is inherited from", async () => {
    const view = await renderPlugin({
      ui: <SystemOnCallRailSection system={system} situation={undefined} />,
      as: reader(),
      apis: [
        mockApi(OncallApi, { whoIsOnCallForSystem: async () => attached }),
      ],
    });
    expect(await view.findByText("Alice")).toBeTruthy();
    expect(view.container.textContent).toContain("Next: Bob");
    expect(view.container.textContent).toContain(
      "Inherited from the group Payments",
    );
  });

  it("says which problems a filtered policy alerts for", async () => {
    const view = await renderPlugin({
      ui: <SystemOnCallRailSection system={system} situation={undefined} />,
      as: reader(),
      apis: [
        mockApi(OncallApi, {
          whoIsOnCallForSystem: async () => ({
            ...attached,
            policy: {
              id: "pol",
              name: "Standard",
              minSeverity: "error" as const,
              problemKindIds: null,
            },
          }),
        }),
      ],
    });
    expect(
      await view.findByText("This policy only alerts for critical problems."),
    ).toBeTruthy();
  });

  it("says nothing is set up when nothing is attached", async () => {
    const view = await renderPlugin({
      ui: <SystemOnCallRailSection system={system} situation={undefined} />,
      as: reader(),
      apis: [
        mockApi(OncallApi, { whoIsOnCallForSystem: async () => unattached }),
      ],
    });
    expect(await view.findByText("Set up on-call")).toBeTruthy();
  });

  it("shows a failed read as an error, never as 'nobody is on call'", async () => {
    const view = await renderPlugin({
      ui: <SystemOnCallRailSection system={system} situation={undefined} />,
      as: reader(),
      apis: [failing()],
    });
    expect(await view.findByText(/^Could not load who is on call\./)).toBeTruthy();
    expect(view.queryByText("Set up on-call")).toBeNull();
    expect(view.container.textContent).not.toContain("Nobody");
  });

  it("renders nothing and calls nothing for a caller who may not read on-call", async () => {
    for (const as of [nobody(), guestPersona()]) {
      const view = await renderPlugin({
        ui: <SystemOnCallRailSection system={system} situation={undefined} />,
        as,
        apis: [
          mockApi(OncallApi, { whoIsOnCallForSystem: async () => attached }),
        ],
      });
      await settle();
      expect(view.container.textContent).toBe("");
      expect(oncallCalls(view.calls)).toBe(0);
      cleanup();
    }
  });
});

describe("team page: On call", () => {
  it("is a card with a heading and the answer", async () => {
    const view = await renderPlugin({
      ui: (
        <TeamOnCallSection
          teamId="t1"
          teamName="Platform"
          canManageThisTeam={false}
        />
      ),
      as: reader(),
      apis: [mockApi(OncallApi, { whoIsOnCallForTeam: async () => attached })],
    });
    expect(await view.findByText("Alice")).toBeTruthy();
    expect(view.getByRole("heading", { name: "On call" })).toBeTruthy();
  });

  it("shows a failed read as an error", async () => {
    const view = await renderPlugin({
      ui: (
        <TeamOnCallSection
          teamId="t1"
          teamName="Platform"
          canManageThisTeam={false}
        />
      ),
      as: reader(),
      apis: [failing()],
    });
    expect(await view.findByText(/^Could not load who is on call\./)).toBeTruthy();
  });

  it("is hidden for a caller who may not read on-call", async () => {
    const view = await renderPlugin({
      ui: (
        <TeamOnCallSection
          teamId="t1"
          teamName="Platform"
          canManageThisTeam={false}
        />
      ),
      as: nobody(),
      apis: [mockApi(OncallApi, { whoIsOnCallForTeam: async () => attached })],
    });
    await settle();
    expect(view.container.textContent).toBe("");
  });
});

describe("groups table: On call cell", () => {
  const ids = ["g1", "g2"];

  it("shows the person on call, a dash for an unattached group", async () => {
    const api = mockApi(OncallApi, {
      whoIsOnCallForGroups: async () => ({
        groups: { g1: attached, g2: unattached },
      }),
    });
    const first = await renderPlugin({
      ui: <GroupOnCallCell groupId="g1" visibleGroupIds={ids} />,
      as: reader(),
      apis: [api],
    });
    expect(await first.findByText("Alice")).toBeTruthy();
    cleanup();
    const second = await renderPlugin({
      ui: <GroupOnCallCell groupId="g2" visibleGroupIds={ids} />,
      as: reader(),
      apis: [api],
    });
    expect(await second.findByText("-")).toBeTruthy();
  });

  it("a failed read says so instead of showing a dash", async () => {
    const view = await renderPlugin({
      ui: <GroupOnCallCell groupId="g1" visibleGroupIds={ids} />,
      as: reader(),
      apis: [failing()],
    });
    expect(await view.findByText(/^Could not load who is on call\./)).toBeTruthy();
    expect(view.queryByText("-")).toBeNull();
  });
});

describe("schedules page", () => {
  const schedule: ScheduleSummary = {
    id: "sched-1",
    name: "Platform rotation",
    description: null,
    timeZone: "Europe/Berlin",
    providerId: "oncall.native",
    providerConfigRef: null,
    externalScheduleId: null,
    createdAt: new Date(0),
    updatedAt: new Date(0),
    layerCount: 2,
  };

  it("lists the schedules the caller may read", async () => {
    const view = await renderPlugin({
      ui: <SchedulesPage />,
      as: reader(),
      apis: [
        mockApi(OncallApi, {
          listSchedules: async () => [schedule],
          whoIsOnCallForSchedules: async () => ({
            schedules: {
              "sched-1": {
                current: [{ userId: "u1", name: "Alice" }],
                unknownReason: null,
              },
            },
          }),
        }),
      ],
      overrides: [session],
    });
    expect(
      (await view.findAllByText("Platform rotation")).length,
    ).toBeGreaterThan(0);
    expect(view.container.textContent).toContain("2 layers");
    // Who is on call now is what the list is opened for (GH-64).
    expect((await view.findAllByText("Alice")).length).toBeGreaterThan(0);
  });

  it("says when who is on call could not be read, never 'Nobody'", async () => {
    const view = await renderPlugin({
      ui: <SchedulesPage />,
      as: reader(),
      apis: [
        mockApi(OncallApi, {
          listSchedules: async () => [schedule],
          whoIsOnCallForSchedules: async () => down(),
        }),
      ],
      overrides: [session],
    });
    expect(
      (await view.findAllByText(/^Could not load who is on call\./)).length,
    ).toBeGreaterThan(0);
    expect(view.container.textContent).not.toContain("Nobody");
  });

  it("shows a failed read as an error, never as 'No on-call schedules yet'", async () => {
    const view = await renderPlugin({
      ui: <SchedulesPage />,
      as: reader(),
      apis: [failing()],
      overrides: [session],
    });
    expect(await view.findByText("Could not load the on-call schedules.")).toBeTruthy();
    expect(view.queryByText("No on-call schedules yet")).toBeNull();
  });

  it("shows the empty state for a ready empty list", async () => {
    const view = await renderPlugin({
      ui: <SchedulesPage />,
      as: reader(),
      apis: [mockApi(OncallApi, { listSchedules: async () => [] })],
      overrides: [session],
    });
    expect(await view.findByText("No on-call schedules yet")).toBeTruthy();
  });
});

describe("extension gating", () => {
  it("the system rail, team card and groups cell are hidden from a caller who may not read on-call", () => {
    const ids = [
      "oncall.system-rail.oncall",
      "oncall.team.oncall",
      "oncall.group-row.oncall",
    ];
    const contributions = (oncallPlugin.extensions ?? []).filter((extension) =>
      ids.includes(extension.id),
    );
    expect(contributions.map((extension) => extension.id).toSorted()).toEqual(
      ids.toSorted(),
    );
    expect(
      filterReadableExtensions({
        extensions: contributions,
        principal: nobody().principal,
      }),
    ).toEqual([]);
    expect(
      filterReadableExtensions({
        extensions: contributions,
        principal: reader().principal,
      }).length,
    ).toBe(3);
  });
});
