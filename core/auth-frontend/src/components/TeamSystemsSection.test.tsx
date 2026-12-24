import "@checkstack/test-utils-frontend/setup";
import { afterAll, beforeEach, describe, expect, it, mock } from "bun:test";
import { render, within } from "@testing-library/react";
import { createGateHarness } from "@checkstack/test-utils-frontend";
import * as realFrontendApi from "@checkstack/frontend-api";
import { ConfirmProvider, ToastProvider } from "@checkstack/ui";
import { authAccess } from "@checkstack/auth-common";
import { expectPresent } from "./access/test-dom";
import type { TeamSystemRow } from "../lib/team-page.logic";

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

const { TeamSystemsSection } = await import("./TeamSystemsSection");

const screen = () => within(document.body);
const MANAGE_TEAMS = `${authAccess.teams.manage.pluginId}.${authAccess.teams.manage.id}`;

const rows: TeamSystemRow[] = [
  { objectId: "s1", name: "Checkout", role: "editor" } as TeamSystemRow,
  { objectId: "gone", name: "Deleted system", role: "editor", deleted: true } as TeamSystemRow,
];

const renderSection = () =>
  render(
    <ToastProvider>
<ConfirmProvider>
      <TeamSystemsSection
        teamId="t1"
        teamName="Payments"
        memberCount={5}
        parentType="catalog.system"
        systems={rows}
        callerInTeam={false}
      />
    </ConfirmProvider>
</ToastProvider>,
  );

describe("TeamSystemsSection: a grant on a deleted system", () => {
  beforeEach(() => harness.reset());

  it("is named as deleted and an administrator can remove it", () => {
    harness.hold([MANAGE_TEAMS]);
    renderSection();
    expectPresent(screen().getByText("Deleted system"));
    expectPresent(
      screen().getByRole("button", { name: "Remove the deleted system from this team" }),
    );
  });

  it("offers a non-administrator no way to remove it", () => {
    harness.hold([]);
    renderSection();
    expectPresent(screen().getByText("Deleted system"));
    expect(
      screen().queryByRole("button", { name: "Remove the deleted system from this team" }),
    ).toBeNull();
  });
});
