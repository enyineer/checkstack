import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import { fireEvent } from "@testing-library/react";
import { useLocation } from "react-router";
import { cleanup, mockApi, renderPlugin } from "@checkstack/test-utils-frontend";
import {
  DEFAULT_TEAM_CHANNEL_SCHEDULE,
  NotificationApi,
  type TeamChannel,
} from "@checkstack/notification-common";
import { TeamChannelsSection } from "./TeamChannelsSection";

afterEach(() => cleanup());

const TEAM = "398dfac4-c981-44a0-aec1-867346449030";

const channel = (overrides: Partial<TeamChannel>): TeamChannel => ({
  id: "c1",
  teamId: TEAM,
  strategyQualifiedId: "notification-slack.slack",
  strategyDisplayName: "Slack",
  name: "#payments-alerts",
  destination: "Slack channel C1",
  enabled: true,
  verified: true,
  createdAt: new Date(0),
  strategyAvailable: true,
  schedule: DEFAULT_TEAM_CHANNEL_SCHEDULE,
  pendingCount: 0,
  address: {},
  storedAddressSecretFields: [],
  ...overrides,
});

const CHANNELS: TeamChannel[] = [
  channel({ id: "c1", lastDeliveredAt: new Date(Date.now() - 3_600_000) }),
  channel({ id: "c2", name: "#ops", verified: false, enabled: false }),
  channel({ id: "c3", name: "#broken", lastError: "404 not found" }),
];

function Where() {
  return <p data-testid="where">{useLocation().pathname}</p>;
}

function api({ canManage }: { canManage: boolean }) {
  return mockApi(NotificationApi, {
    getTeamChannelAccess: async () => ({ canManage, canView: true }),
    listTeamChannelStrategies: async () => [],
    listTeamChannels: async () => CHANNELS,
    listTeamFollows: async () => [],
  });
}

describe("TeamChannelsSection", () => {
  it("lists each channel with its state and no inline form", async () => {
    const view = await renderPlugin({
      ui: <TeamChannelsSection teamId={TEAM} teamName="QA" canManageThisTeam />,
      apis: [api({ canManage: true })],
    });
    expect(await view.findByText("#payments-alerts")).toBeTruthy();
    expect(view.getByText("Working")).toBeTruthy();
    expect(view.getByText("Waiting for code")).toBeTruthy();
    expect(view.getByText("Not working")).toBeTruthy();
    expect(view.getByText(/Last delivery .* ago/)).toBeTruthy();
    expect(view.queryByRole("combobox", { name: "Channel type" })).toBeNull();
    expect(view.queryByRole("textbox", { name: "Search destinations" })).toBeNull();
  });

  it("gives the name its own line on a phone, above the state and the buttons", async () => {
    const view = await renderPlugin({
      ui: <TeamChannelsSection teamId={TEAM} teamName="QA" canManageThisTeam />,
      apis: [api({ canManage: true })],
    });
    const name = await view.findByText("#ops");
    expect(name.className).not.toContain("truncate");
    const row = name.closest("li")?.firstElementChild;
    expect(row?.className).toContain("flex-col");
    expect(row?.className).toContain("sm:flex-row");
    // The state shares no line with the name.
    expect(row?.firstElementChild?.contains(view.getByText("Waiting for code"))).toBe(false);
  });

  it("opens the add and edit pages from the list", async () => {
    const view = await renderPlugin({
      ui: (
        <>
          <Where />
          <TeamChannelsSection teamId={TEAM} teamName="QA" canManageThisTeam />
        </>
      ),
      apis: [api({ canManage: true })],
    });
    fireEvent.click(await view.findByRole("button", { name: /new channel/i }));
    expect((await view.findByTestId("where")).textContent).toBe(
      `/notifications/teams/${TEAM}/channels/new`,
    );
    fireEvent.click(view.getByRole("button", { name: "Edit #ops" }));
    expect((await view.findByTestId("where")).textContent).toBe(
      `/notifications/teams/${TEAM}/channels/c2`,
    );
  });

  it("asks before deleting a channel", async () => {
    const view = await renderPlugin({
      ui: <TeamChannelsSection teamId={TEAM} teamName="QA" canManageThisTeam />,
      apis: [api({ canManage: true })],
    });
    fireEvent.click(await view.findByRole("button", { name: "Delete #ops" }));
    expect(await view.findByText(/stops receiving the team's alerts/)).toBeTruthy();
  });

  it("shows a member both cards read-only (no New channel, Edit or Delete)", async () => {
    const view = await renderPlugin({
      ui: <TeamChannelsSection teamId={TEAM} teamName="QA" canManageThisTeam={false} />,
      apis: [api({ canManage: false })],
    });
    expect(await view.findByText("Channels")).toBeTruthy();
    expect(await view.findByText("Following")).toBeTruthy();
    expect(await view.findByText("#ops")).toBeTruthy();
    expect(view.queryByRole("button", { name: /new channel/i })).toBeNull();
    expect(view.queryByRole("button", { name: "Edit #ops" })).toBeNull();
    expect(view.queryByRole("button", { name: "Delete #ops" })).toBeNull();
  });
});
