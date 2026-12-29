import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import { act, fireEvent, waitFor } from "@testing-library/react";
import { cleanup, mockApi, renderPlugin } from "@checkstack/test-utils-frontend";
import {
  DEFAULT_TEAM_CHANNEL_SCHEDULE,
  NotificationApi,
  notificationRoutes,
  type TeamChannel,
  type TeamChannelStrategy,
} from "@checkstack/notification-common";
import { AuthApi } from "@checkstack/auth-common";
import { notificationPlugin } from "../../index";

afterEach(() => cleanup());

/** Type into a controlled input (Bun + React quirk, see the integration editor test). */
function typeInto(el: HTMLElement, value: string): void {
  act(() => {
    el.focus();
    fireEvent.focusIn(el);
  });
  fireEvent.change(el, { target: { value } });
  fireEvent.keyUp(el);
}

const TEAM = "398dfac4-c981-44a0-aec1-867346449030";

const strategies: TeamChannelStrategy[] = [
  {
    qualifiedId: "notification-slack.slack",
    displayName: "Slack",
    description: "Post to a Slack channel.",
    addressSchema: {
      type: "object",
      properties: { channelId: { type: "string", title: "Channel id", minLength: 1 } },
      required: ["channelId"],
    },
    instructions: "Invite the Checkstack app to the channel first.",
    supportsSearch: true,
  },
  {
    qualifiedId: "notification-webhook.webhook",
    displayName: "Webhook",
    addressSchema: {
      type: "object",
      properties: { url: { type: "string", title: "URL", "x-secret": true } },
      required: ["url"],
    },
    supportsSearch: false,
  },
];

const stored: TeamChannel = {
  id: "c9",
  teamId: TEAM,
  strategyQualifiedId: "notification-webhook.webhook",
  strategyDisplayName: "Webhook",
  name: "#ops",
  destination: "Webhook",
  enabled: true,
  verified: false,
  createdAt: new Date(0),
  strategyAvailable: true,
  schedule: DEFAULT_TEAM_CHANNEL_SCHEDULE,
  pendingCount: 0,
  address: {},
  storedAddressSecretFields: [],
};

const sent = { status: "sent", challengeId: "ch1", expiresAt: new Date(Date.now() + 600_000) } as const;

function api({ canManage = true, list = [], confirmOk = true }: {
  canManage?: boolean;
  list?: TeamChannel[];
  confirmOk?: boolean;
} = {}) {
  return mockApi(NotificationApi, {
    getTeamChannelAccess: async () => ({ canManage, canView: true }),
    listTeamChannelStrategies: async () => strategies,
    searchTeamDestinations: async () => [
      { address: { channelId: "C1" }, label: "#payments-alerts", description: "public" },
    ],
    listTeamChannels: async () => list,
    createTeamChannel: async () => ({ id: "c1", code: sent }),
    sendTeamChannelCode: async () => sent,
    confirmTeamChannel: async () =>
      confirmOk ? { ok: true } : { ok: false, reason: "wrong", attemptsLeft: 2 },
    updateTeamChannel: async () => ({}),
  });
}

const teamApi = () =>
  mockApi(AuthApi, {
    getTeam: async () => ({ id: TEAM, name: "Payments", members: [], managers: [], applications: [] }),
  });

const addPage = ({ apis }: { apis: ReturnType<typeof api>[] }) =>
  renderPlugin({
    plugin: notificationPlugin,
    route: notificationRoutes.routes.teamChannelNew,
    routeParams: { teamId: TEAM },
    apis: [...apis, teamApi()],
  });

describe("New team channel", () => {
  it("shows the steps in order, locked until the one before is done", async () => {
    const view = await addPage({ apis: [api()] });
    expect(await view.findByRole("radio", { name: /Slack/ })).toBeTruthy();
    expect(view.getByText("Choose a type first")).toBeTruthy();
    expect(view.getAllByText("Send the code first").length).toBe(1);
    expect(view.getByText("Available after the channel is verified")).toBeTruthy();
    expect(view.getByRole("button", { name: "Send code" })).toBeTruthy();
    expect(view.getByText("Step 1 of 4: Type")).toBeTruthy();
  });

  it("walks type, destination, code and delivery", async () => {
    const view = await addPage({ apis: [api()] });
    fireEvent.click(await view.findByRole("radio", { name: /Slack/ }));

    // A picked destination fills the address and names the channel.
    fireEvent.click(await view.findByText("#payments-alerts"));
    expect((view.getByLabelText("Name") as HTMLInputElement).value).toBe("#payments-alerts");
    expect(view.getByText("Invite the Checkstack app to the channel first.")).toBeTruthy();

    fireEvent.click(view.getByRole("button", { name: "Send code" }));
    const code = await view.findByLabelText("Code");
    // The new step starts without a complaint about the code nobody typed yet.
    expect(view.queryByText(/Fix before saving/)).toBeNull();
    expect(view.getAllByRole("button", { name: /confirm/i })).toHaveLength(1);
    expect(view.getAllByText(/A code was sent to the channel/).length).toBeGreaterThan(0);
    expect(view.getByRole("button", { name: "Confirm channel" })).toBeTruthy();
    // Resending waits out its cooldown.
    expect(view.getByRole("button", { name: /Send again in \d+ s/ }).hasAttribute("disabled")).toBe(true);

    typeInto(code, "123456");
    fireEvent.click(view.getByRole("button", { name: "Confirm channel" }));
    await waitFor(() => expect(view.queryByLabelText("Code")).toBeNull());
    expect(await view.findByRole("button", { name: "Save" })).toBeTruthy();

    const names = view.calls.map((call) => call.procedure);
    expect(names).toContain("createTeamChannel");
    expect(names).toContain("confirmTeamChannel");
    const created = view.calls.find((call) => call.procedure === "createTeamChannel");
    expect(created?.input).toEqual({
      teamId: TEAM,
      strategyQualifiedId: "notification-slack.slack",
      name: "#payments-alerts",
      address: { channelId: "C1" },
    });
  });

  it("blocks Send code with what is missing and sends nothing", async () => {
    const view = await addPage({ apis: [api()] });
    fireEvent.click(await view.findByRole("radio", { name: /Webhook/ }));
    fireEvent.click(view.getByRole("button", { name: "Send code" }));
    expect((await view.findAllByText(/^Enter a name\.?$/)).length).toBeGreaterThan(0);
    expect(view.calls.some((call) => call.procedure === "createTeamChannel")).toBe(false);
  });

  it("says why a wrong code failed and keeps the code step open", async () => {
    const view = await addPage({ apis: [api({ confirmOk: false })] });
    fireEvent.click(await view.findByRole("radio", { name: /Slack/ }));
    fireEvent.click(await view.findByText("#payments-alerts"));
    fireEvent.click(view.getByRole("button", { name: "Send code" }));
    typeInto(await view.findByLabelText("Code"), "000000");
    fireEvent.click(view.getByRole("button", { name: "Confirm channel" }));
    expect(await view.findByText(/That code is not right. 2 attempts left./)).toBeTruthy();
  });

  it("refuses someone who may not manage the team", async () => {
    const view = await addPage({ apis: [api({ canManage: false })] });
    await waitFor(() => expect(view.queryByRole("radio", { name: /Slack/ })).toBeNull());
    expect(view.calls.some((call) => call.procedure === "createTeamChannel")).toBe(false);
  });

  it("answers a refused team like one that does not exist", async () => {
    const refuse = async (): Promise<never> => {
      throw Object.assign(new Error("Forbidden"), { code: "FORBIDDEN", status: 403 });
    };
    const view = await addPage({
      apis: [
        mockApi(NotificationApi, {
          getTeamChannelAccess: refuse,
          listTeamChannelStrategies: refuse,
        }),
      ],
    });
    expect(await view.findByText("Team not found")).toBeTruthy();
    expect(view.container.textContent).not.toContain("Access denied");
  });
});

describe("Edit team channel", () => {
  const editPage = ({ list }: { list: TeamChannel[] }) =>
    renderPlugin({
      plugin: notificationPlugin,
      route: notificationRoutes.routes.teamChannelEdit,
      routeParams: { teamId: TEAM, channelId: "c9" },
      apis: [api({ list })],
    });

  it("fixes the type, keeps secret fields blank and offers the code of an unconfirmed channel", async () => {
    const view = await editPage({ list: [stored] });
    expect(await view.findByDisplayValue("#ops")).toBeTruthy();
    // The type is a fixed row, not a choice.
    expect(view.queryByRole("radio", { name: /Slack/ })).toBeNull();
    expect(view.getByText("Webhook")).toBeTruthy();
    // Nothing is stored in secret, so nothing is said about secrets.
    expect(view.queryByText(/Saved secrets are not shown/)).toBeNull();
    // Nothing changed and the channel waits for its code: only the save bar sends it.
    fireEvent.click(view.getByRole("button", { name: "Send code" }));
    await waitFor(() =>
      expect(view.calls.some((call) => call.procedure === "sendTeamChannelCode")).toBe(true),
    );
    expect(await view.findByRole("button", { name: "Confirm channel" })).toBeTruthy();
  });

  it("says that secrets are kept when the channel has some", async () => {
    const view = await editPage({ list: [{ ...stored, storedAddressSecretFields: ["url"] }] });
    expect(await view.findByText(/Saved secrets are not shown/)).toBeTruthy();
  });

  it("saves only what changed", async () => {
    const view = await editPage({ list: [{ ...stored, verified: true }] });
    typeInto(await view.findByDisplayValue("#ops"), "#ops-new");
    fireEvent.click(await view.findByRole("button", { name: "Save changes" }));
    await waitFor(() =>
      expect(view.calls.find((call) => call.procedure === "updateTeamChannel")?.input).toEqual({
        id: "c9",
        name: "#ops-new",
      }),
    );
  });

  it("names a channel that does not exist", async () => {
    const view = await editPage({ list: [] });
    expect(await view.findByText("Channel not found")).toBeTruthy();
  });
});
