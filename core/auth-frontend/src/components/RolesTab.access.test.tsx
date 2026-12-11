import "@checkstack/test-utils-frontend/setup";
import { afterAll, beforeEach, describe, expect, it, mock } from "bun:test";
import { fireEvent, render, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { createGateHarness } from "@checkstack/test-utils-frontend";
import * as realFrontendApi from "@checkstack/frontend-api";
import { ConfirmProvider, ToastProvider } from "@checkstack/ui";
import { authAccess } from "@checkstack/auth-common";
import {
  expectAttribute,
  expectDisabled,
  expectEnabled,
  expectPresent,
} from "./access/test-dom";
import { TEST_CATALOG, makeRole } from "./access/catalog.fixture";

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

function renderTab(rules: string[]) {
  harness.hold(rules);
  harness.setApi("auth.api", {
    useSession: () => ({ data: { user: { id: "me" } }, isPending: false }),
  });
  harness.setQueryData({
    "auth.getCapabilities": TEST_CATALOG,
    "auth.getMyAccessRules": { accessRules: rules, isInAnyTeam: false },
  });
  return render(
    <MemoryRouter>
      <ToastProvider>
<ConfirmProvider>
        <RolesTab
          roles={roles}
          accessRulesList={[]}
          userRoleIds={["admin"]}
          canReadRoles
        />
      </ConfirmProvider>
</ToastProvider>
    </MemoryRouter>,
  );
}

describe("RolesTab", () => {
  beforeEach(() => harness.reset());

  it("shows presets as built-in, custom roles apart and guests separately", () => {
    renderTab([READ_ROLES, MANAGE_ROLES]);
    expectPresent(screen().getByText("Built-in roles"));
    expect(screen().getAllByText("Built-in")).toHaveLength(2);
    expectPresent(screen().getByText("Custom roles"));
    expect(screen().getAllByText("On-call").length).toBeGreaterThan(0);
    expectPresent(screen().getByText("Guests"));
    expectAttribute(
      screen().getByRole("link", { name: "Manage guest access" }),
      "href",
      "/settings/access/guests",
    );
    // Presets are read-only: no edit action on them, only duplicate.
    expect(screen().queryByLabelText("Edit Viewer")).toBeNull();
    expect(screen().getAllByText("Duplicate as custom")).toHaveLength(2);
    expectPresent(screen().getByText("Your role"));
  });

  it("lets a role manager create, edit, duplicate and delete", () => {
    renderTab([READ_ROLES, MANAGE_ROLES]);
    expectEnabled(screen().getByRole("button", { name: /Create role/ }));
    // The table renders a desktop and a mobile layout; check every copy.
    for (const label of ["Edit On-call", "Delete On-call"]) {
      for (const button of screen().getAllByLabelText(label)) {
        expectEnabled(button);
      }
    }
    expectEnabled(screen().getByLabelText("Duplicate On-call"));
  });

  it("gives a reader no way to change anything", () => {
    renderTab([READ_ROLES]);
    expect(screen().queryByRole("button", { name: /Create role/ })).toBeNull();
    for (const label of ["Edit On-call", "Delete On-call"]) {
      for (const button of screen().getAllByLabelText(label)) {
        expectDisabled(button);
      }
    }
    for (const button of screen().getAllByRole("button", { name: /Duplicate as custom/ })) {
      expectDisabled(button);
    }
  });

  it("opens the editor on a duplicate of a preset and reviews before saving", async () => {
    renderTab([READ_ROLES, MANAGE_ROLES, "*"]);
    harness.setQueryData({
      "auth.getCapabilities": TEST_CATALOG,
      "auth.getMyAccessRules": { accessRules: ["*"], isInAnyTeam: false },
      "auth.previewRoleChange": {
        valid: true,
        issues: [],
        summary: "Create role.",
        diff: {
          gainedCapabilities: ["incident.view", "catalog.viewSystems"],
          lostCapabilities: [],
          gainedRules: [],
          lostRules: [],
          adminLevelGained: [],
        },
        effectiveCapabilities: [],
        affected: { users: 0, applications: 0, guests: false },
        warnings: [],
      },
    });
    fireEvent.click(
      screen().getAllByRole("button", { name: /Duplicate as custom/ })[0]!,
    );
    const name = await screen().findByLabelText(/^Name/);
    expect((name as HTMLInputElement).value).toBe("Viewer (copy)");
    fireEvent.click(screen().getByRole("button", { name: "Review changes" }));
    // The diff dialog is shown before anything is written.
    expectPresent(await screen().findByText(/Create "Viewer \(copy\)"\?/));
    expect(harness.calls).toHaveLength(0);
    fireEvent.click(screen().getByRole("button", { name: "Create role" }));
    await waitFor(() => expect(harness.calls).toHaveLength(1));
    expect(harness.calls[0]).toMatchObject({
      procedure: "createCustomRole",
      input: { name: "Viewer (copy)", basePreset: "viewer" },
    });
  });
});
