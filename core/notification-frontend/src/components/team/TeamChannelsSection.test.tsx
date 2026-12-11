import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import { fireEvent } from "@testing-library/react";
import { cleanup, mockApi, renderPlugin } from "@checkstack/test-utils-frontend";
import { NotificationApi, type TeamChannelStrategy } from "@checkstack/notification-common";
import { TeamChannelsSection } from "./TeamChannelsSection";

afterEach(() => cleanup());

const TEAM = "398dfac4-c981-44a0-aec1-867346449030";

/** Picker strategies like Slack and Discord: they list destinations themselves. */
const strategies: TeamChannelStrategy[] = [
  {
    qualifiedId: "notification-slack.slack",
    displayName: "Slack",
    addressSchema: {
      type: "object",
      properties: { channelId: { type: "string", title: "Channel id" } },
      required: ["channelId"],
    },
    instructions: "Invite the Checkstack app to the channel first.",
    supportsSearch: true,
  },
  {
    qualifiedId: "notification-discord.discord",
    displayName: "Discord",
    addressSchema: {
      type: "object",
      properties: { channelId: { type: "string", title: "Channel id" } },
      required: ["channelId"],
    },
    supportsSearch: true,
  },
];

function api({ canManage, searched }: { canManage: boolean; searched?: string[] }) {
  return mockApi(NotificationApi, {
    getTeamChannelAccess: async () => ({ canManage, canView: true }),
    listTeamChannelStrategies: async () => strategies,
    searchTeamDestinations: async ({ strategyQualifiedId }) => {
      searched?.push(strategyQualifiedId);
      return strategyQualifiedId === "notification-slack.slack"
        ? [{ address: { channelId: "C1" }, label: "#payments-alerts", description: "public" }]
        : [{ address: { channelId: "D1" }, label: "#ops", description: "Ops server" }];
    },
    listTeamChannels: async () => [],
    listTeamFollows: async () => [],
  });
}

describe("TeamChannelsSection", () => {
  it("renders the Slack and Discord destination pickers for a manager", async () => {
    const searched: string[] = [];
    const view = await renderPlugin({
      ui: <TeamChannelsSection teamId={TEAM} teamName="QA" canManageThisTeam />,
      apis: [api({ canManage: true, searched })],
    });
    fireEvent.click(await view.findByRole("button", { name: /add channel/i }));
    fireEvent.click(await view.findByRole("combobox", { name: "Channel type" }));
    fireEvent.click(await view.findByRole("option", { name: "Slack" }));
    expect(await view.findByRole("textbox", { name: "Search destinations" })).toBeTruthy();
    expect(await view.findByText("#payments-alerts")).toBeTruthy();
    expect(view.getByText("Invite the Checkstack app to the channel first.")).toBeTruthy();

    fireEvent.click(view.getByRole("combobox", { name: "Channel type" }));
    fireEvent.click(await view.findByRole("option", { name: "Discord" }));
    expect(await view.findByText("#ops")).toBeTruthy();
    expect(searched).toContain("notification-slack.slack");
    expect(searched).toContain("notification-discord.discord");
  });

  it("shows a member both cards read-only (no Add channel)", async () => {
    const view = await renderPlugin({
      ui: <TeamChannelsSection teamId={TEAM} teamName="QA" canManageThisTeam={false} />,
      apis: [api({ canManage: false })],
    });
    expect(await view.findByText("Channels")).toBeTruthy();
    expect(await view.findByText("Following")).toBeTruthy();
    expect(view.queryByRole("button", { name: /add channel/i })).toBeNull();
  });
});
