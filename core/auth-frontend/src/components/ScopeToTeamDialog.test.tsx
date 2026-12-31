import "@checkstack/test-utils-frontend/setup";
import { afterAll, afterEach, beforeEach, describe, expect, it, mock } from "bun:test";
import { cleanup, render, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { createGateHarness } from "@checkstack/test-utils-frontend";
import * as realFrontendApi from "@checkstack/frontend-api";
import { ConfirmProvider, PageLayout, ToastProvider } from "@checkstack/ui";
import { authAccess } from "@checkstack/auth-common";
import { expectPresent } from "./access/test-dom";

const realFrontendApiModule = { ...realFrontendApi };
const harness = createGateHarness();

mock.module("@checkstack/frontend-api", () => ({
  ...realFrontendApiModule,
  useApi: harness.useApi,
  usePluginClient: harness.usePluginClient,
}));

afterAll(() => {
  mock.module("@checkstack/frontend-api", () => realFrontendApiModule);
});
afterEach(() => cleanup());

const screen = () => within(document.body);
const holds = (...rules: Array<{ pluginId: string; id: string }>) =>
  harness.hold(rules.map((rule) => `${rule.pluginId}.${rule.id}`));
const show = (ui: React.ReactElement) =>
  render(
    <MemoryRouter>
      <ToastProvider>
        <ConfirmProvider>
          <PageLayout title="Access">{ui}</PageLayout>
        </ConfirmProvider>
      </ToastProvider>
    </MemoryRouter>,
  );

const { ScopeToTeamDialog } = await import("./ScopeToTeamDialog");

const system = (n: number) => ({ id: `s${n}`, name: `system-${n}` });

describe("ScopeToTeamDialog", () => {
  beforeEach(() => harness.reset());

  it.each([
    [[{ id: "s1", name: "checkout-api" }], "Give a team access to checkout-api", "Its members can open this system"],
    [[1, 2, 3, 4].map(system), "Give a team access to 4 systems", "Its members can open these systems"],
  ])("names what it is about (%#)", (resources, title, text) => {
    holds(authAccess.teams.manage);
    harness.setQueryData({ "auth.getTeams": [{ id: "t1", name: "Payments" }] });
    show(
      <ScopeToTeamDialog
        open
        onOpenChange={() => {}}
        resourceType="catalog.system"
        noun="system"
        resources={resources}
      />,
    );
    const dialog = screen().getByRole("dialog");
    expectPresent(within(dialog).getByText(title));
    expect(dialog.textContent).toContain(text);
    expect(dialog.textContent).toContain("Nobody loses access.");
    expect(dialog.textContent).toContain("Owning team");
    expect(dialog.textContent).not.toMatch(/resource|scope/i);
  });
});
