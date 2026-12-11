import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { StrategyCard, type DeliveryStrategy } from "./StrategyCard";

afterEach(() => cleanup());

const teams: DeliveryStrategy = {
  qualifiedId: "notification-teams.teams",
  displayName: "Microsoft Teams",
  ownerPluginId: "notification-teams",
  contactResolution: { type: "oauth-link" },
  requiresUserConfig: false,
  requiresOAuthLink: true,
  configSchema: {
    type: "object",
    properties: { tenantId: { type: "string", title: "Tenant id" } },
  },
  enabled: false,
};

describe("StrategyCard (Notification routing)", () => {
  // Regression (UX critic M10): cards showed "From: notification-teams",
  // "OAuth link" next to "OAuth", and a greyed "Disabled" button that looked
  // like a disabled control.
  it("shows no plugin id and one plain badge", () => {
    const view = render(<StrategyCard strategy={teams} onUpdate={async () => {}} />);
    expect(view.queryByText(/From:/)).toBeNull();
    expect(view.queryByText("OAuth")).toBeNull();
    expect(view.getByText("Each person connects their own account")).toBeTruthy();
  });

  it("uses a labelled switch and offers Set up while configuration is missing", () => {
    const view = render(<StrategyCard strategy={teams} onUpdate={async () => {}} />);
    const toggle = view.getByRole("switch", { name: "Microsoft Teams enabled" });
    expect(toggle.hasAttribute("disabled")).toBe(true);
    fireEvent.click(view.getByRole("button", { name: "Set up Microsoft Teams" }));
    expect(view.getByText("Tenant id")).toBeTruthy();
  });
});
