import "@checkstack/test-utils-frontend/setup";
import { afterAll, afterEach, beforeEach, describe, expect, it, mock } from "bun:test";
import { cleanup, fireEvent, render, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { createGateHarness, TestQueryProvider } from "@checkstack/test-utils-frontend";
import * as realFrontendApi from "@checkstack/frontend-api";
import { ConfirmProvider, ToastProvider } from "@checkstack/ui";
import { authAccess } from "@checkstack/auth-common";
import {
  expectChecked,
  expectDisabled,
  expectEnabled,
  expectPresent,
  expectText,
  expectUnchecked,
} from "./access/test-dom";
import { TEST_CATALOG, makeRole } from "./access/catalog.fixture";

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

const { RoleEditorPage } = await import("./RoleEditorPage");

const screen = () => within(document.body);
const rule = (r: { pluginId: string; id: string }) => `${r.pluginId}.${r.id}`;
const MANAGE_ROLES = rule(authAccess.roles.manage);
const READ_ROLES = rule(authAccess.roles.read);
const READ_USERS = rule(authAccess.users.read);

const oncall = makeRole({
  id: "oncall",
  name: "On-call",
  basePreset: "viewer",
  capabilities: {
    added: ["incident.respond"],
    removed: [],
    effective: [
      "catalog.viewSystems",
      "healthcheck.viewStatus",
      "incident.view",
      "incident.respond",
    ],
  },
});
const viewer = makeRole({ id: "viewer", name: "Viewer", kind: "preset" });
const anonymous = makeRole({ id: "anonymous", name: "Anonymous", kind: "anonymous" });

const validPreview = {
  valid: true,
  issues: [],
  summary: "Change.",
  diff: {
    gainedCapabilities: ["incident.manage"],
    lostCapabilities: ["incident.respond"],
    gainedRules: [],
    lostRules: [],
    adminLevelGained: ["incident.manage"],
  },
  effectiveCapabilities: [],
  affected: { users: 4, applications: 1, guests: false },
  warnings: ["Grants admin-level capabilities (Manage incidents). Grant these deliberately."],
};

/** Where the page navigated to, as a test id. */
function Landed() {
  const location = useLocation();
  return <div data-testid={`at:${location.pathname}${location.search}`} />;
}

function renderPage({
  path,
  rules = [READ_ROLES, MANAGE_ROLES],
  held = ["*"],
  myRoles = [],
  extra = {},
}: {
  path: string;
  /** Rules the gates see. */
  rules?: string[];
  /** The admin's effective rules (escalation guard). */
  held?: string[];
  /** Roles the signed-in admin holds. */
  myRoles?: string[];
  extra?: Record<string, unknown>;
}) {
  harness.hold(rules);
  harness.setApi("auth.api", {
    useSession: () => ({ data: { user: { id: "me" } }, isPending: false }),
  });
  harness.setQueryData({
    "auth.getRoles": [viewer, oncall, anonymous],
    "auth.getCapabilities": TEST_CATALOG,
    "auth.getAccessRules": [{ id: "foo.bar.read", description: "Foo" }],
    "auth.getUsers": [{ id: "me", roles: myRoles }],
    "auth.getMyAccessRules": { accessRules: held, isInAnyTeam: false },
    ...extra,
  });
  return render(
    <TestQueryProvider>
    <MemoryRouter initialEntries={[path]}>
      <ToastProvider>
        <ConfirmProvider>
          <Routes>
            <Route path="/settings/access/role/new" element={<RoleEditorPage />} />
            <Route path="/settings/access/role/:roleId" element={<RoleEditorPage />} />
            <Route path="*" element={<Landed />} />
          </Routes>
        </ConfirmProvider>
      </ToastProvider>
    </MemoryRouter>
    </TestQueryProvider>,
  );
}

describe("RoleEditorPage: routes", () => {
  beforeEach(() => harness.reset());

  it("opens a blank role on the create route, in sections", async () => {
    renderPage({ path: "/settings/access/role/new" });
    expectPresent(await screen().findByRole("heading", { name: "New role", level: 1 }));
    for (const section of ["Basics", "Starting point", "What this role allows", "Detailed permissions"]) {
      expectPresent(screen().getByRole("heading", { name: section, level: 2 }));
    }
    expect((screen().getByLabelText(/^Name/) as HTMLInputElement).value).toBe("");
    expectEnabled(screen().getByRole("button", { name: "Review and create" }));
  });

  it("duplicates the role named by ?from=", async () => {
    renderPage({ path: "/settings/access/role/new?from=oncall" });
    const name = await screen().findByLabelText(/^Name/);
    expect((name as HTMLInputElement).value).toBe("On-call (copy)");
    expectChecked(screen().getByLabelText("Respond to incidents"));
  });

  it("opens a custom role for editing, with nothing to save until it changes", async () => {
    renderPage({ path: "/settings/access/role/oncall" });
    expectPresent(await screen().findByRole("heading", { name: "On-call", level: 1 }));
    expectDisabled(screen().getByRole("button", { name: "No changes" }));
    fireEvent.click(screen().getByLabelText("Manage incidents"));
    expectEnabled(screen().getByRole("button", { name: "Review changes" }));
  });

  it("keeps a built-in preset read-only and offers to duplicate it", async () => {
    renderPage({ path: "/settings/access/role/viewer" });
    expectPresent(await screen().findByText(/Built-in roles cannot be changed/));
    expect(
      screen().getByRole("link", { name: "Duplicate Viewer" }).getAttribute("href"),
    ).toBe("/settings/access/role/new?from=viewer");
    expect(screen().queryByLabelText(/^Name/)).toBeNull();
  });

  it("sends the guest role to Guest access", async () => {
    renderPage({ path: "/settings/access/role/anonymous" });
    expect(
      (await screen().findByRole("link", { name: "Choose what visitors can see" })).getAttribute("href"),
    ).toBe("/settings/access/guests");
  });

  it("says a missing role does not exist instead of opening an empty form", async () => {
    renderPage({ path: "/settings/access/role/gone" });
    expectPresent(await screen().findByText(/This role does not exist/));
    expect(screen().queryByLabelText(/^Name/)).toBeNull();
  });

  it("shows a failed load, never an empty form", async () => {
    renderPage({
      path: "/settings/access/role/oncall",
      extra: { "auth.getRoles": new Error("backend down") },
    });
    expectPresent(await screen().findByText("Could not load the role."));
    expect(screen().queryByText(/backend down/)).toBeNull();
    expect(screen().queryByLabelText(/^Name/)).toBeNull();
  });

  it("denies a caller who cannot change roles", async () => {
    renderPage({ path: "/settings/access/role/new", rules: [READ_ROLES] });
    expectPresent(await screen().findByText(/Access denied/));
    expect(screen().queryByRole("button", { name: "Review and create" })).toBeNull();
  });
});

describe("RoleEditorPage: capability matrix", () => {
  beforeEach(() => harness.reset());

  it("ticks what the role holds and locks what another capability needs", async () => {
    renderPage({ path: "/settings/access/role/oncall" });
    const respond = await screen().findByLabelText("Respond to incidents");
    expectChecked(respond);
    expectEnabled(respond);
    const view = screen().getByLabelText("View incidents");
    expectChecked(view);
    expectDisabled(view);
    expect(
      screen().getAllByText(/Included because "Respond to incidents" needs it/).length,
    ).toBeGreaterThan(0);
    // Closed lines say how much of a feature is ticked; the level is explained
    // once and no row carries a warning.
    expectPresent(screen().getByText("2 of 3"));
    expectPresent(screen().getByText("Look at things, change nothing."));
    expect(screen().queryByText(/grant deliberately/)).toBeNull();
    expectPresent(screen().getAllByText("4 selected")[0]);
  });

  it("disables what the admin cannot hand out, with the reason", async () => {
    renderPage({
      path: "/settings/access/role/oncall",
      held: [
        "catalog.viewSystems.rule",
        "healthcheck.viewStatus.rule",
        "incident.view.rule",
        "incident.respond.rule",
      ],
    });
    const manage = await screen().findByLabelText("Manage incidents");
    expectDisabled(manage);
    expectUnchecked(manage);
    expectPresent(screen().getByText(/you do not have "Manage incidents" yourself/));
  });

  it("locks a role the admin holds themselves", async () => {
    renderPage({
      path: "/settings/access/role/oncall",
      rules: [READ_ROLES, MANAGE_ROLES, READ_USERS],
      held: ["incident.view.rule"],
      myRoles: ["oncall"],
    });
    expectPresent(await screen().findByText(/You have this role yourself, so you cannot change it/));
    expectDisabled(screen().getByLabelText("Respond to incidents"));
    expectDisabled(screen().getByLabelText(/^Name/));
  });

  it("starts from scratch or from a built-in role", async () => {
    renderPage({ path: "/settings/access/role/new" });
    expectPresent(await screen().findByRole("radio", { name: /From scratch/ }));
    expect(screen().getAllByText("This role does not allow anything yet.").length).toBeGreaterThan(0);
    expect(screen().queryByLabelText("Respond to incidents")).toBeNull();
    fireEvent.click(screen().getByRole("radio", { name: /Responder/ }));
    // The features it ticks something in open by themselves.
    expectChecked(await screen().findByLabelText("Respond to incidents"));
  });

  // Regression (fin/8): "From scratch: Nothing is ticked." on a role that has permissions.
  it("does not call a role empty that has permissions", async () => {
    renderPage({ path: "/settings/access/role/oncall" });
    expectChecked(await screen().findByLabelText("Respond to incidents"));
    expect(screen().queryByText(/Nothing is ticked/)).toBeNull();
    expectPresent(screen().getByText("Only what you tick yourself."));
  });

  it("shows only what is selected on request", async () => {
    renderPage({ path: "/settings/access/role/oncall" });
    expectPresent(await screen().findByLabelText("Manage incidents"));
    fireEvent.click(screen().getByLabelText("Selected only"));
    expect(screen().queryByLabelText("Manage incidents")).toBeNull();
    expectPresent(screen().getByLabelText("Respond to incidents"));
  });
});

describe("RoleEditorPage: saving", () => {
  beforeEach(() => harness.reset());

  it("jumps to a missing name instead of saving", async () => {
    renderPage({ path: "/settings/access/role/new" });
    fireEvent.click(await screen().findByRole("button", { name: "Review and create" }));
    expect((await screen().findAllByText("Enter a name.")).length).toBeGreaterThan(0);
    expect(screen().getByLabelText(/^Name/).getAttribute("aria-invalid")).toBe("true");
    expect(screen().queryByText(/Create ".*"\?/)).toBeNull();
    expect(harness.calls).toHaveLength(0);
  });

  it("reviews the diff, saves the reviewed draft and returns to the roles list", async () => {
    renderPage({
      path: "/settings/access/role/oncall",
      extra: { "auth.previewRoleChange": validPreview },
    });
    fireEvent.click(await screen().findByLabelText("Manage incidents"));
    fireEvent.click(screen().getByRole("button", { name: "Review changes" }));

    expectPresent(await screen().findByText("Affects 4 users and 1 application."));
    expectText(screen().getByRole("region", { name: "Added" }), "Manage incidents");
    expectText(screen().getByRole("region", { name: "Taken away" }), "Respond to incidents");
    expect(harness.calls).toHaveLength(0);

    fireEvent.click(screen().getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(harness.calls).toHaveLength(1));
    expect(harness.calls[0]).toMatchObject({
      procedure: "updateCustomRole",
      input: {
        id: "oncall",
        name: "On-call",
        basePreset: "viewer",
        addedCapabilities: ["incident.manage", "incident.respond"],
      },
    });
    expectPresent(await screen().findByTestId("at:/settings/access/roles"));
  });

  it("creates a duplicated role after the review", async () => {
    renderPage({
      path: "/settings/access/role/new?from=viewer",
      extra: { "auth.previewRoleChange": { ...validPreview, diff: { ...validPreview.diff, lostCapabilities: [] } } },
    });
    expect(((await screen().findByLabelText(/^Name/)) as HTMLInputElement).value).toBe("Viewer (copy)");
    fireEvent.click(screen().getByRole("button", { name: "Review and create" }));
    expectPresent(await screen().findByText(/Create "Viewer \(copy\)"\?/));
    fireEvent.click(screen().getByRole("button", { name: "Create role" }));
    await waitFor(() => expect(harness.calls).toHaveLength(1));
    expect(harness.calls[0]).toMatchObject({
      procedure: "createCustomRole",
      input: { name: "Viewer (copy)", basePreset: "viewer" },
    });
    expectPresent(await screen().findByTestId("at:/settings/access/roles"));
  });

  it("lists every validation issue in the review and cannot be saved", async () => {
    renderPage({
      path: "/settings/access/role/oncall",
      extra: {
        "auth.previewRoleChange": {
          ...validPreview,
          valid: false,
          issues: [
            {
              code: "removed-but-required",
              path: "removedCapabilities.0",
              message: "View incidents stays because Respond to incidents needs it.",
              fix: "Also remove Respond to incidents.",
            },
            {
              code: "unknown-rule",
              path: "extraRules.0",
              message: "Rule does not exist.",
              fix: "Pick a rule from the list.",
            },
          ],
        },
      },
    });
    fireEvent.click(await screen().findByLabelText("Manage incidents"));
    fireEvent.click(screen().getByRole("button", { name: "Review changes" }));
    expectPresent(await screen().findByText(/2 problems/));
    expectPresent(screen().getByText(/Pick a rule from the list/));
    expectDisabled(screen().getByRole("button", { name: "Save changes" }));
    expect(harness.calls).toHaveLength(0);
  });
});
