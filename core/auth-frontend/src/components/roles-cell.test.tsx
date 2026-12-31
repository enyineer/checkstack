import "@checkstack/test-utils-frontend/setup";
import { afterAll, afterEach, beforeEach, describe, expect, it, mock } from "bun:test";
import { cleanup, fireEvent, render, waitFor, within } from "@testing-library/react";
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
const click = (name: string | RegExp) =>
  fireEvent.click(screen().getByRole("button", { name }));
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
import { makeRole } from "./access/catalog.fixture";

const { UsersTab } = await import("./UsersTab");
const { ApplicationsTab } = await import("./ApplicationsTab");

const roles = [
  makeRole({ id: "viewer", name: "Viewer", kind: "preset", description: "Can see everything." }),
  makeRole({ id: "editor", name: "Editor", kind: "preset" }),
  makeRole({ id: "admin", name: "Admin", kind: "preset" }),
];
const users = [
  { id: "me", name: "Me", email: "admin@checkstack.com", emailVerified: true, roles: ["admin"] },
  { id: "u1", name: "Alex", email: "alex@example.com", emailVerified: true, roles: ["viewer", "legacy"] },
];

function showUsers() {
  holds(authAccess.users.read, authAccess.users.manage, authAccess.roles.manage);
  return show(
    <UsersTab
      users={users}
      roles={roles}
      strategies={[]}
      currentUserId="me"
      canReadUsers
      canReadRoles
      canReadTeams
    />,
  );
}

describe("RolesCell: users", () => {
  beforeEach(() => harness.reset());

  it("sends nothing while ticking, then one call with the whole list", async () => {
    showUsers();
    click("Edit roles of Alex");
    expectPresent(await screen().findByText("Can see everything."));
    fireEvent.click(screen().getByRole("checkbox", { name: "Editor" }));
    expect(harness.calls).toHaveLength(0);
    click("Save changes");
    await waitFor(() => expect(harness.calls).toHaveLength(1));
    // A role the dialog does not offer is kept.
    expect(harness.calls[0]).toMatchObject({
      procedure: "updateUserRoles",
      input: { userId: "u1", roles: ["legacy", "viewer", "editor"] },
    });
  });

  it("asks before somebody becomes an administrator", async () => {
    showUsers();
    click("Edit roles of Alex");
    fireEvent.click(await screen().findByRole("checkbox", { name: "Admin" }));
    click("Save changes");
    expectPresent(await screen().findByText("Make Alex an administrator?"));
    expectPresent(
      screen().getByText("Administrators can change everything, including your access."),
    );
    expect(harness.calls).toHaveLength(0);
    click("Make administrator");
    await waitFor(() => expect(harness.calls).toHaveLength(1));
  });

  it("offers neither roles nor Delete on your own row, whoever you are", async () => {
    showUsers();
    expectPresent(
      screen().getByText("You cannot change your own roles. Ask another administrator."),
    );
    expect(screen().queryByRole("button", { name: "Edit roles of Me" })).toBeNull();
    click("More actions for Me");
    expectPresent(await screen().findByRole("menuitem", { name: "View sessions" }));
    expect(screen().queryByRole("menuitem", { name: "Delete" })).toBeNull();
  });
});

describe("RolesCell: applications", () => {
  beforeEach(() => harness.reset());

  it("asks nothing of the server before Save changes", async () => {
    holds(authAccess.applications);
    harness.setQueryData({
      "auth.getApplications": [
        { id: "a1", name: "Deploy pipeline", roles: ["viewer"], createdById: "me", createdAt: new Date() },
      ],
    });
    show(<ApplicationsTab roles={roles} canManageApplications />);
    expect(screen().getAllByRole("button", { name: "New application" })).toHaveLength(1);
    expect(screen().queryByRole("checkbox")).toBeNull();
    click("Edit roles of Deploy pipeline");
    fireEvent.click(await screen().findByRole("checkbox", { name: "Editor" }));
    expect(harness.calls).toHaveLength(0);
    click("Save changes");
    await waitFor(() => expect(harness.calls).toHaveLength(1));
    expect(harness.calls[0]).toMatchObject({
      procedure: "updateApplication",
      input: { id: "a1", roles: ["viewer", "editor"] },
    });
  });
});
