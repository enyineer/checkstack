import "@checkstack/test-utils-frontend/setup";
import { afterAll, beforeEach, describe, expect, it, mock } from "bun:test";
import { cleanup, fireEvent, render, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { createGateHarness } from "@checkstack/test-utils-frontend";
import * as realFrontendApi from "@checkstack/frontend-api";
import { ConfirmProvider, PageLayout, ToastProvider } from "@checkstack/ui";
import { authAccess, type RoleDto } from "@checkstack/auth-common";
import {
  expectAttribute,
  expectDisabled,
  expectEnabled,
  expectPresent,
} from "./access/test-dom";
import {
  TEST_CATALOG,
  VISITOR_CATALOG,
  VISITOR_DEFAULTS,
  makeRole,
  makeVisitorRole,
} from "./access/catalog.fixture";

// Snapshot the real module before mocking so it can be restored.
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

const { RolesTab } = await import("./RolesTab");

/** Where a click navigated to (path and query), as a test id. */
function Landed() {
  const location = useLocation();
  return <div data-testid={`at:${location.pathname}${location.search}`} />;
}

// `screen` is bound before the DOM exists in this runner; query the body instead.
const screen = () => within(document.body);

const ruleId = (rule: { pluginId: string; id: string }) =>
  `${rule.pluginId}.${rule.id}`;
const MANAGE_ROLES = ruleId(authAccess.roles.manage);
const READ_ROLES = ruleId(authAccess.roles.read);

const roles = [
  makeRole({
    id: "viewer",
    name: "Viewer",
    kind: "preset",
    description: "See everything.",
    capabilities: { added: [], removed: [], effective: ["incident.view"] },
  }),
  makeRole({ id: "admin", name: "Admin", kind: "preset" }),
  makeRole({
    id: "oncall",
    name: "On-call",
    basePreset: "viewer",
    capabilities: {
      added: ["incident.respond"],
      removed: [],
      effective: ["catalog.viewSystems", "incident.view", "incident.respond"],
    },
  }),
  makeRole({
    id: "anonymous",
    name: "Anonymous",
    kind: "anonymous",
    isAssignable: false,
    capabilities: { added: [], removed: [], effective: [] },
  }),
];

function renderTab(rules: string[], visitors?: RoleDto) {
  const catalog = visitors ? VISITOR_CATALOG : TEST_CATALOG;
  const shown = visitors
    ? roles.map((role) => (role.id === "anonymous" ? visitors : role))
    : roles;
  harness.hold(rules);
  harness.setApi("auth.api", {
    useSession: () => ({ data: { user: { id: "me" } }, isPending: false }),
  });
  harness.setQueryData({
    "auth.getCapabilities": catalog,
    "auth.getMyAccessRules": { accessRules: rules, isInAnyTeam: false },
  });
  return render(
    <MemoryRouter initialEntries={["/settings/access/roles"]}>
      <ToastProvider>
        <ConfirmProvider>
          <Routes>
            <Route
              path="/settings/access/roles"
              element={
                <PageLayout title="Roles">
                  <RolesTab roles={shown} userRoleIds={["admin"]} canReadRoles />
                </PageLayout>
              }
            />
            <Route path="*" element={<Landed />} />
          </Routes>
        </ConfirmProvider>
      </ToastProvider>
    </MemoryRouter>,
  );
}

describe("RolesTab", () => {
  beforeEach(() => harness.reset());

  it("says what visitors can really open, also what is open by default", () => {
    renderTab([READ_ROLES], makeVisitorRole({ extraRules: VISITOR_DEFAULTS }));
    expectPresent(
      screen().getByText(/Right now they have: View public dashboards and View published status pages\./),
    );
    cleanup();
    renderTab([READ_ROLES], makeVisitorRole());
    expectPresent(screen().getByText(/Right now they only see the sign-in page\./));
  });

  it("shows presets as built-in, custom roles apart and guests separately", () => {
    renderTab([READ_ROLES, MANAGE_ROLES]);
    expectPresent(screen().getByText("Built-in roles"));
    expect(screen().getAllByText("Built-in")).toHaveLength(2);
    expectPresent(screen().getByText("Your own roles"));
    expect(screen().getAllByText("On-call").length).toBeGreaterThan(0);
    expectPresent(screen().getByText("Visitors who are not signed in"));
    expectAttribute(
      screen().getByRole("link", { name: "Choose what they can see" }),
      "href",
      "/settings/access/guests",
    );
    // Presets are read-only: no edit action on them, only duplicate.
    expect(screen().queryByLabelText("Edit Viewer")).toBeNull();
    expect(screen().getAllByRole("button", { name: /^Duplicate/ })).toHaveLength(2);
    expectPresent(screen().getByText(/Built-in roles cannot be changed/));
    expectPresent(screen().getByText("Your role"));
  });

  it("lets a role manager create, edit, duplicate and delete", () => {
    renderTab([READ_ROLES, MANAGE_ROLES]);
    expectEnabled(screen().getByRole("button", { name: /New role/ }));
    // Edit is the row's primary action: a link to the role editor.
    expectAttribute(
      screen().getByRole("link", { name: "Edit On-call" }),
      "href",
      "/settings/access/role/oncall",
    );
    // Duplicate and delete sit behind the row's menu.
    fireEvent.click(screen().getByRole("button", { name: "More actions for On-call" }));
    for (const name of ["Duplicate", "Delete"]) {
      expectEnabled(screen().getByRole("menuitem", { name }));
    }
  });

  it("gives a reader no way to change anything", () => {
    renderTab([READ_ROLES]);
    expect(screen().queryByRole("button", { name: /New role/ })).toBeNull();
    expect(screen().queryByRole("link", { name: "Edit On-call" })).toBeNull();
    expectDisabled(screen().getByRole("button", { name: "Edit On-call" }));
    fireEvent.click(screen().getByRole("button", { name: "More actions for On-call" }));
    for (const name of [/^Duplicate/, /^Delete/]) {
      expectDisabled(screen().getByRole("menuitem", { name }));
    }
    for (const button of screen().getAllByRole("button", { name: /^Duplicate/ })) {
      expectDisabled(button);
    }
  });

  it("opens the role editor page for new, duplicate and edit", async () => {
    renderTab([READ_ROLES, MANAGE_ROLES]);
    fireEvent.click(screen().getByRole("button", { name: /New role/ }));
    expectPresent(await screen().findByTestId("at:/settings/access/role/new"));

    cleanup();
    renderTab([READ_ROLES, MANAGE_ROLES]);
    fireEvent.click(
      screen().getAllByRole("button", { name: /^Duplicate/ })[0]!,
    );
    expectPresent(
      await screen().findByTestId("at:/settings/access/role/new?from=viewer"),
    );

    cleanup();
    renderTab([READ_ROLES, MANAGE_ROLES]);
    fireEvent.click(screen().getByRole("link", { name: "Edit On-call" }));
    expectPresent(await screen().findByTestId("at:/settings/access/role/oncall"));
    // Nothing is written from the list itself.
    expect(harness.calls).toHaveLength(0);
  });
});
