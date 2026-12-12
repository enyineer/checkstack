import "@checkstack/test-utils-frontend/setup";
import { afterAll, beforeEach, describe, expect, it, mock } from "bun:test";
import { fireEvent, render, waitFor, within } from "@testing-library/react";
import { createGateHarness } from "@checkstack/test-utils-frontend";
import * as realFrontendApi from "@checkstack/frontend-api";
import { ToastProvider } from "@checkstack/ui";
import { authAccess } from "@checkstack/auth-common";
import {
  expectDisabled,
  expectPresent,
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

const { GuestAccessTab } = await import("./GuestAccessTab");

const screen = () => within(document.body);
const MANAGE_ROLES = `${authAccess.roles.manage.pluginId}.${authAccess.roles.manage.id}`;
const READ_ROLES = `${authAccess.roles.read.pluginId}.${authAccess.roles.read.id}`;

function anonymous(effective: string[]) {
  return makeRole({
    id: "anonymous",
    name: "Anonymous",
    kind: "anonymous",
    isAssignable: false,
    capabilities: { added: effective, removed: [], effective },
  });
}

function renderTab({ rules, effective }: { rules: string[]; effective: string[] }) {
  harness.hold(rules);
  harness.setApi("auth.api", {
    useSession: () => ({ data: { user: { id: "me" } }, isPending: false }),
  });
  harness.setQueryData({
    "auth.getCapabilities": TEST_CATALOG,
    "auth.getMyAccessRules": { accessRules: ["*"], isInAnyTeam: false },
    "auth.previewRoleChange": {
      valid: true,
      issues: [],
      summary: "Change.",
      diff: {
        gainedCapabilities: ["incident.view"],
        lostCapabilities: [],
        gainedRules: [],
        lostRules: [],
        adminLevelGained: [],
      },
      effectiveCapabilities: [],
      affected: { users: 0, applications: 0, guests: true },
      warnings: [
        "This is the guest role: every visitor who is not signed in is affected, and private systems stay hidden.",
      ],
    },
  });
  return render(
    <ToastProvider>
      <GuestAccessTab roles={[anonymous(effective)]} canReadRoles />
    </ToastProvider>,
  );
}

describe("GuestAccessTab", () => {
  beforeEach(() => harness.reset());

  it("offers every guest preset plus 'no guest access' and marks the current one", () => {
    renderTab({
      rules: [MANAGE_ROLES],
      effective: ["catalog.viewSystems", "healthcheck.viewStatus"],
    });
    expectPresent(screen().getByText("What can people see without signing in?"));
    expectPresent(screen().getByText("No guest access"));
    expectPresent(screen().getByText("Published pages only"));
    expectPresent(screen().getByText("Degraded systems"));
    expectPresent(screen().getByText("Status overview"));
    expectPresent(screen().getByText("Current"));
    expectDisabled(screen().getByRole("button", { name: "In use: Degraded systems" }));
  });

  it("summarises what guests see today and how to preview it", () => {
    renderTab({ rules: [MANAGE_ROLES], effective: ["incident.view", "catalog.viewSystems"] });
    expectPresent(screen().getByText("What a guest sees today"));
    // The area list names the capability once ("View incidents." plus its description).
    expect(screen().getAllByText("View incidents.").length).toBeGreaterThan(0);
    expectPresent(screen().getByText(/Preview as guest/));
  });

  it("says so when guests see nothing", () => {
    renderTab({ rules: [MANAGE_ROLES], effective: [] });
    expectPresent(screen().getByText(/Guests who open Checkstack land on the sign-in page/));
    expectDisabled(screen().getByRole("button", { name: "In use: No guest access" }));
  });

  it("applies a preset only after the diff review", async () => {
    renderTab({ rules: [MANAGE_ROLES], effective: [] });
    fireEvent.click(screen().getByRole("button", { name: "Apply: Status overview" }));
    expectPresent(
      await screen().findByText(/every visitor who is not signed in is affected/),
    );
    expect(harness.calls).toHaveLength(0);
    fireEvent.click(screen().getByRole("button", { name: "Apply" }));
    await waitFor(() => expect(harness.calls).toHaveLength(1));
    expect(harness.calls[0]).toMatchObject({
      procedure: "updateCustomRole",
      input: {
        id: "anonymous",
        basePreset: "none",
        addedCapabilities: ["healthcheck.viewStatus", "incident.view"],
      },
    });
  });

  it("is read-only without the roles.manage capability", () => {
    renderTab({ rules: [READ_ROLES], effective: [] });
    for (const button of screen().getAllByRole("button", { name: /^Apply: / })) {
      expectDisabled(button);
    }
    expectDisabled(screen().getByRole("button", { name: /Choose capabilities/ }));
  });

  it("lists only guest-safe capabilities when choosing yourself", () => {
    renderTab({ rules: [MANAGE_ROLES], effective: [] });
    fireEvent.click(screen().getByRole("button", { name: /Choose capabilities/ }));
    expectPresent(screen().getByLabelText("View incidents"));
    // Respond and manage are not guest-safe: not offered at all.
    expect(screen().queryByLabelText("Respond to incidents")).toBeNull();
    expect(screen().queryByLabelText("Manage incidents")).toBeNull();
  });
});
