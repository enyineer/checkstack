import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import { cleanup, render } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { DeliveryChannelList } from "./DeliveryChannelList";
import type { DeliveryStrategy } from "./deliveryChannels.logic";

afterEach(() => cleanup());

const base = {
  ownerPluginId: "notification-teams",
  contactResolution: { type: "oauth-link" as const },
  requiresUserConfig: false,
  requiresOAuthLink: true,
  storedSecretFields: [],
};

const teams: DeliveryStrategy = {
  ...base,
  qualifiedId: "notification-teams.teams",
  displayName: "Microsoft Teams",
  description: "Send notifications to Microsoft Teams.",
  configSchema: {
    type: "object",
    properties: { tenantId: { type: "string", title: "Tenant id" } },
    required: ["tenantId"],
  },
  enabled: false,
  configured: false,
  delivery: { state: "unknown" },
};

const slack: DeliveryStrategy = {
  ...base,
  qualifiedId: "notification-slack.slack",
  displayName: "Slack",
  contactResolution: { type: "user-config" },
  configSchema: { type: "object", properties: { botToken: { type: "string" } } },
  config: {},
  enabled: true,
  configured: true,
  delivery: { state: "failing", reason: "The webhook answered 404." },
};

function renderList(strategies: DeliveryStrategy[]) {
  return render(
    <MemoryRouter>
      <DeliveryChannelList strategies={strategies} />
    </MemoryRouter>,
  );
}

describe("DeliveryChannelList", () => {
  it("offers Set up for a channel with missing settings and Edit for the rest", () => {
    const view = renderList([teams, slack]);
    const setUp = view.getByRole("link", { name: "Set up Microsoft Teams" });
    expect(setUp.getAttribute("href")).toContain("/channel/notification-teams.teams");
    expect(view.getByRole("link", { name: "Edit Slack" })).toBeTruthy();
  });

  it("shows each status and no inline form", () => {
    const view = renderList([teams, slack]);
    expect(view.getByText("Not set up")).toBeTruthy();
    expect(view.getByText("Not working")).toBeTruthy();
    expect(view.getByText("Last delivery: The webhook answered 404.")).toBeTruthy();
    expect(view.queryByText("Tenant id")).toBeNull();
    expect(view.queryByRole("switch")).toBeNull();
  });

  it("describes a channel in one line, falling back to how people connect", () => {
    const view = renderList([teams, slack]);
    expect(view.getByText("Send notifications to Microsoft Teams.")).toBeTruthy();
    expect(view.getByText("Each person enters their own address")).toBeTruthy();
  });
});
