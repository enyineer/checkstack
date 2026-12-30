import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import { act, fireEvent, waitFor } from "@testing-library/react";
import {
  cleanup,
  mockApi,
  renderPlugin,
  userPersona,
} from "@checkstack/test-utils-frontend";
import { AuthApi } from "@checkstack/auth-common";
import { VoiceApi } from "@checkstack/voice-common";
import { ProblemsApi } from "@checkstack/problems-common";
import {
  oncallRoutes,
  type EscalationPolicy,
  type OnCallUser as PolicyPerson,
} from "@checkstack/oncall-common";
import { OncallApi } from "../api";
import oncallPlugin from "../index";

afterEach(() => cleanup());

function typeInto(el: HTMLElement, value: string): void {
  act(() => {
    el.focus();
    fireEvent.focusIn(el);
  });
  fireEvent.change(el, { target: { value } });
  fireEvent.keyUp(el);
}

const existing: EscalationPolicy = {
  id: "pol-1",
  name: "Production incidents",
  description: null,
  repeatCount: 1,
  minSeverity: "info" as const,
  problemKindIds: null,
  createdAt: new Date(0),
  updatedAt: new Date(0),
  levels: [
    {
      id: "lv-1",
      position: 0,
      timeoutMinutes: 10,
      callFlowId: "flow-urgent",
      targets: [{ kind: "schedule", id: "sched-1" }],
    },
    {
      id: "lv-2",
      position: 1,
      timeoutMinutes: 30,
      callFlowId: null,
      targets: [{ kind: "team", id: "team-1" }],
    },
  ],
};

const withPerson: EscalationPolicy & { people: PolicyPerson[] } = {
  ...existing,
  levels: [
    {
      id: "lv-1",
      position: 0,
      timeoutMinutes: 10,
      callFlowId: null,
      targets: [
        { kind: "user", id: "user-hannah" },
        { kind: "user", id: "user-gone" },
      ],
    },
  ],
  people: [
    { userId: "user-hannah", name: "Hannah Lindqvist" },
    { userId: "user-gone", name: null },
  ],
};

const api = ({
  getFails = false,
  policy = { ...existing, people: [] } as EscalationPolicy & {
    people: PolicyPerson[];
  },
  flowsFail = false,
  warnAbout = [] as Array<{ userId: string; name: string }>,
}: {
  policy?: EscalationPolicy & { people: PolicyPerson[] };
  getFails?: boolean;
  flowsFail?: boolean;
  warnAbout?: Array<{
    userId: string;
    name: string;
    kind?: "cannot-operate-pages" | "no-alert-channel";
  }>;
} = {}) => [
  mockApi(OncallApi, {
    getPolicy: async () => {
      if (getFails) throw new Error("backend down");
      return policy;
    },
    createPolicy: async () => ({ id: "pol-new", warnings: [] }),
    previewPolicyWarnings: async () =>
      warnAbout.map((w) => ({
        kind: w.kind ?? ("cannot-operate-pages" as const),
        userId: w.userId,
        name: w.name,
        message: `${w.name} lacks the page operate permission.`,
      })),
    updatePolicy: async () => ({ id: "pol-1", warnings: [] }),
    listSchedules: async () => [
      {
        id: "sched-1",
        name: "Platform rotation",
        description: null,
        timeZone: "UTC",
        providerId: "oncall.native",
        providerConfigRef: null,
        externalScheduleId: null,
        createdAt: new Date(0),
        updatedAt: new Date(0),
        layerCount: 1,
      },
    ],
  }),
  mockApi(VoiceApi, {
    listCallFlows: async () => {
      if (flowsFail) throw new Error("voice down");
      return {
        flows: [
          {
            id: "flow-urgent",
            name: "Urgent",
            scope: { kind: "global" as const },
            isDefault: false,
            language: "en",
            nodeCount: 3,
            updatedAt: "2026-01-01T00:00:00Z",
          },
        ],
      };
    },
  }),
  mockApi(ProblemsApi, {
    listProblemKinds: async () => [
      {
        kindId: "healthcheck.check-failing",
        ownerPluginId: "healthcheck",
        label: "Health check failing",
        description: "",
        icon: "Activity",
        recoveryDefaultMs: 0,
        clear: "edge" as const,
      },
    ],
  }),
  mockApi(AuthApi, {
    getTeams: async () => [
      {
        id: "team-1",
        name: "SRE",
        description: null,
        memberCount: 3,
        isManager: false,
        systemCount: 0,
      },
    ],
  }),
];

const callsTo = (calls: { procedure: string }[], procedure: string) =>
  calls.filter((call) => call.procedure === procedure);
const nameInput = (view: { container: HTMLElement }) =>
  view.container.querySelector("#ep-name") as HTMLInputElement | null;

describe("policy editor: create", () => {
  it("renders the sections with one empty step", async () => {
    const view = await renderPlugin({
      plugin: oncallPlugin,
      route: oncallRoutes.routes.policyCreate,
      apis: api(),
    });
    expect(
      await view.findByRole("heading", {
        name: "New escalation policy",
        level: 1,
      }),
    ).toBeTruthy();
    for (const section of ["Basics", "Steps", "Which problems alert"]) {
      expect(
        view.getByRole("heading", { name: section, level: 2 }),
      ).toBeTruthy();
    }
    expect(
      view.getByRole("heading", { name: "Step 1", level: 3 }),
    ).toBeTruthy();
  });

  it("blocks saving until the policy has a name and every step has a target", async () => {
    const view = await renderPlugin({
      plugin: oncallPlugin,
      route: oncallRoutes.routes.policyCreate,
      apis: api(),
    });
    await view.findByRole("heading", {
      name: "New escalation policy",
      level: 1,
    });
    const buttons = view.getAllByRole("button", { name: "Create escalation policy" });
    fireEvent.click(buttons[buttons.length - 1]!);
    expect(
      (await view.findAllByText("Enter a name.")).length,
    ).toBeGreaterThan(0);
    expect(view.container.textContent).toContain(
      "Step 1 needs somebody to alert",
    );
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(callsTo(view.calls, "createPolicy")).toEqual([]);
  });

  it("says nothing about the other fields when only the name was filled in and left", async () => {
    const view = await renderPlugin({
      plugin: oncallPlugin,
      route: oncallRoutes.routes.policyCreate,
      apis: api(),
    });
    const name = await view.findByLabelText(/^Name/);
    fireEvent.blur(name);
    expect(view.queryByText("Enter a name.")).toBeNull();
    typeInto(name, "Payments");
    fireEvent.blur(name);
    expect(view.container.textContent).not.toContain("Step 1 needs somebody to alert");
  });

  it("is refused for a caller who may not create policies", async () => {
    const view = await renderPlugin({
      plugin: oncallPlugin,
      route: oncallRoutes.routes.policyCreate,
      as: userPersona({ rules: [] }),
      apis: api(),
    });
    expect(view.accessDenied).toBe(true);
  });
});

describe("policy editor: edit", () => {
  it("treats what was saved as the stored policy from then on", async () => {
    const view = await renderPlugin({
      plugin: oncallPlugin,
      route: oncallRoutes.routes.policyEdit,
      routeParams: { policyId: "pol-1" },
      apis: api(),
    });
    await waitFor(() => expect(nameInput(view)).toBeTruthy());
    const before = nameInput(view)!.value;
    typeInto(nameInput(view)!, "Renamed");
    fireEvent.click(view.getByRole("button", { name: "Save changes" }));
    expect(await view.findByRole("button", { name: "No changes" })).toBeTruthy();
    typeInto(nameInput(view)!, "Something else");
    fireEvent.click(await view.findByRole("button", { name: /^(Discard|Undo|Reset)/ }));
    await waitFor(() => expect(nameInput(view)!.value).toBe("Renamed"));
    typeInto(nameInput(view)!, before);
    fireEvent.click(await view.findByRole("button", { name: "Save changes" }));
    await waitFor(() =>
      expect(callsTo(view.calls, "updatePolicy")).toHaveLength(2),
    );
  });

  it("loads the steps in order with the names of their targets", async () => {
    const view = await renderPlugin({
      plugin: oncallPlugin,
      route: oncallRoutes.routes.policyEdit,
      routeParams: { policyId: "pol-1" },
      apis: api(),
    });
    await view.findByRole("heading", { name: "Escalation policy", level: 1 });
    expect(nameInput(view)!.value).toBe("Production incidents");
    await waitFor(() => {
      expect(view.container.textContent).toContain("Platform rotation");
      expect(view.container.textContent).toContain("SRE");
    });
    expect(
      view.getByRole("heading", { name: "Step 2", level: 3 }),
    ).toBeTruthy();
    expect(view.getByRole("button", { name: "No changes" })).toBeTruthy();
  });

  it("shows the name of a saved person target, never the raw id", async () => {
    const view = await renderPlugin({
      plugin: oncallPlugin,
      route: oncallRoutes.routes.policyEdit,
      routeParams: { policyId: "pol-1" },
      apis: api({ policy: withPerson }),
    });
    await view.findByRole("heading", { name: "Escalation policy", level: 1 });
    await waitFor(() => {
      expect(view.container.textContent).toContain("Hannah Lindqvist");
    });
    expect(view.container.textContent).toContain("Unknown person");
    expect(view.container.textContent).not.toContain("user-hannah");
    expect(view.container.textContent).not.toContain("user-gone");
  });

  it("saves a change and keeps the call flow reference of a step", async () => {
    const view = await renderPlugin({
      plugin: oncallPlugin,
      route: oncallRoutes.routes.policyEdit,
      routeParams: { policyId: "pol-1" },
      apis: api(),
    });
    await view.findByRole("heading", { name: "Escalation policy", level: 1 });
    typeInto(nameInput(view)!, "Prod incidents");
    fireEvent.click(view.getByRole("button", { name: "Save changes" }));
    await waitFor(() =>
      expect(callsTo(view.calls, "updatePolicy")).toHaveLength(1),
    );
    const [call] = callsTo(view.calls, "updatePolicy") as unknown as {
      input: {
        id: string;
        name: string;
        levels: Array<{ callFlowId: string | null; timeoutMinutes: number }>;
      };
    }[];
    expect(call!.input).toMatchObject({ id: "pol-1", name: "Prod incidents" });
    expect(
      call!.input.levels.map((l) => [l.timeoutMinutes, l.callFlowId]),
    ).toEqual([
      [10, "flow-urgent"],
      [30, null],
    ]);
  });

  it("shows a failed load as an error, never as an empty form", async () => {
    const view = await renderPlugin({
      plugin: oncallPlugin,
      route: oncallRoutes.routes.policyEdit,
      routeParams: { policyId: "pol-1" },
      apis: api({ getFails: true }),
    });
    expect(await view.findByText("Could not load the escalation policy.")).toBeTruthy();
    expect(nameInput(view)).toBeNull();
  });
});

describe("policy editor: call flow picker and acknowledge warnings", () => {
  it("shows the call flow a step uses, read through the voice contract", async () => {
    const view = await renderPlugin({
      plugin: oncallPlugin,
      route: oncallRoutes.routes.policyEdit,
      routeParams: { policyId: "pol-1" },
      apis: api(),
    });
    await view.findByRole("heading", { name: "Escalation policy", level: 1 });
    await waitFor(() => {
      const trigger = view.getByRole("combobox", {
        name: "Call flow for step 1",
      });
      expect(trigger.textContent).toContain("Urgent");
      const second = view.getByRole("combobox", {
        name: "Call flow for step 2",
      });
      expect(second.textContent).toContain("Use the default call flow");
    });
  });

  it("says so when the call flows cannot be loaded, instead of hiding the choice", async () => {
    const view = await renderPlugin({
      plugin: oncallPlugin,
      route: oncallRoutes.routes.policyEdit,
      routeParams: { policyId: "pol-1" },
      apis: api({ flowsFail: true }),
    });
    await view.findByRole("heading", { name: "Escalation policy", level: 1 });
    await waitFor(() =>
      expect(view.container.textContent).toContain(
        "Could not load the call flows",
      ),
    );
  });

  it("warns, before saving, about a person who cannot acknowledge alerts that were sent to others", async () => {
    const view = await renderPlugin({
      plugin: oncallPlugin,
      route: oncallRoutes.routes.policyEdit,
      routeParams: { policyId: "pol-1" },
      apis: api({
        warnAbout: [
          { userId: "u9", name: "Dana Doe" },
          { userId: "u9", name: "Dana Doe", kind: "no-alert-channel" },
        ],
      }),
    });
    await view.findByRole("heading", { name: "Escalation policy", level: 1 });
    await waitFor(
      () => {
        expect(view.container.textContent).toContain(
          "1 person can only acknowledge alerts sent to them",
        );
        expect(view.container.textContent).toContain(
          "1 person can only be reached in the app",
        );
        expect(view.container.textContent).toContain("Dana Doe");
      },
      { timeout: 3000 },
    );
  });

  it("shows no warning when everybody may operate", async () => {
    const view = await renderPlugin({
      plugin: oncallPlugin,
      route: oncallRoutes.routes.policyEdit,
      routeParams: { policyId: "pol-1" },
      apis: api(),
    });
    await view.findByRole("heading", { name: "Escalation policy", level: 1 });
    await new Promise((resolve) => setTimeout(resolve, 700));
    expect(view.container.textContent).not.toContain(
      "can only acknowledge",
    );
  });
});

describe("policy editor: which problems alert", () => {
  const edit = async (policy: EscalationPolicy & { people: PolicyPerson[] }) => {
    const view = await renderPlugin({
      plugin: oncallPlugin,
      route: oncallRoutes.routes.policyEdit,
      routeParams: { policyId: "pol-1" },
      apis: api({ policy }),
    });
    await view.findByRole("heading", { name: "Escalation policy", level: 1 });
    return view;
  };

  it("saves a stored minimum and keeps a kind whose plugin is gone, never showing its id", async () => {
    const view = await edit({
      ...existing,
      people: [],
      minSeverity: "error",
      problemKindIds: ["gone.kind"],
    });
    expect(
      await view.findByText("Unknown kind (its plugin is not installed)"),
    ).toBeTruthy();
    expect(view.getByText("Health check failing")).toBeTruthy();
    expect(view.container.textContent).not.toContain("gone.kind");
    typeInto(nameInput(view)!, "Critical");
    fireEvent.click(view.getByRole("button", { name: "Save changes" }));
    await waitFor(() =>
      expect(callsTo(view.calls, "updatePolicy")).toHaveLength(1),
    );
    const [call] = callsTo(view.calls, "updatePolicy") as unknown as {
      input: { minSeverity: string; problemKindIds: string[] | null };
    }[];
    expect(call!.input).toMatchObject({
      minSeverity: "error",
      problemKindIds: ["gone.kind"],
    });
  });

  it("lets the gone kind be removed for another one", async () => {
    const view = await edit({
      ...existing,
      people: [],
      problemKindIds: ["gone.kind"],
    });
    const gone = await view.findByLabelText(
      "Unknown kind (its plugin is not installed)",
    );
    fireEvent.click(view.getByLabelText("Health check failing"));
    fireEvent.click(gone);
    fireEvent.click(view.getByRole("button", { name: "Save changes" }));
    await waitFor(() =>
      expect(callsTo(view.calls, "updatePolicy")).toHaveLength(1),
    );
    const [call] = callsTo(view.calls, "updatePolicy") as unknown as {
      input: { problemKindIds: string[] | null };
    }[];
    expect(call!.input.problemKindIds).toEqual(["healthcheck.check-failing"]);
  });
});
