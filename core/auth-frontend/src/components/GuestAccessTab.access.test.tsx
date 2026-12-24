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

  it("offers nothing, every preset and a choice of your own, with the stored one picked", () => {
    renderTab({
      rules: [MANAGE_ROLES],
      effective: ["catalog.viewSystems", "healthcheck.viewStatus"],
    });
    const names = screen().getAllByRole("radio").map((radio) => radio.textContent ?? "");
    for (const title of ["Nothing", "Published pages only", "Systems and their health", "Status overview", "Choose yourself"]) {
      expect(names.some((name) => name.startsWith(title))).toBe(true);
    }
    expect(screen().getByRole("radio", { name: /^Systems and their health/ }).getAttribute("aria-checked")).toBe("true");
    expectDisabled(screen().getByRole("button", { name: "No changes" }));
  });

  it("changes nothing before Save changes and the review", async () => {
    renderTab({ rules: [MANAGE_ROLES], effective: [] });
    fireEvent.click(screen().getByRole("radio", { name: /^Status overview/ }));
    expect(harness.calls).toHaveLength(0);
    fireEvent.click(screen().getByRole("button", { name: "Save changes" }));
    expectPresent(
      await screen().findByText(/every visitor who is not signed in is affected/),
    );
    expect(harness.calls).toHaveLength(0);
    const dialog = within(screen().getByRole("dialog"));
    fireEvent.click(dialog.getByRole("button", { name: "Save changes" }));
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
    for (const radio of screen().getAllByRole("radio")) expectDisabled(radio);
    expect(screen().queryByRole("button", { name: /changes/ })).toBeNull();
  });

  it("offers only what visitors may have when choosing yourself", () => {
    renderTab({ rules: [MANAGE_ROLES], effective: ["catalog.viewSystems", "incident.view"] });
    expectPresent(screen().getByLabelText("View incidents"));
    // Respond and manage are not guest-safe: not offered at all.
    expect(screen().queryByLabelText("Respond to incidents")).toBeNull();
    expect(screen().queryByLabelText("Manage incidents")).toBeNull();
  });
});
