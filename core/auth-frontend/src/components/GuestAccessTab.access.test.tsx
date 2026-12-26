import "@checkstack/test-utils-frontend/setup";
import { afterAll, beforeEach, describe, expect, it, mock } from "bun:test";
import { fireEvent, render, waitFor, within } from "@testing-library/react";
import { createGateHarness } from "@checkstack/test-utils-frontend";
import * as realFrontendApi from "@checkstack/frontend-api";
import { ToastProvider } from "@checkstack/ui";
import { authAccess, type RoleDto } from "@checkstack/auth-common";
import {
  expectDisabled,
  expectPresent,
} from "./access/test-dom";
import {
  TEST_CATALOG,
  VISITOR_CATALOG,
  VISITOR_DEFAULTS,
  makeVisitorRole,
} from "./access/catalog.fixture";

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

function renderTab({
  rules,
  effective = [],
  catalog = TEST_CATALOG,
  role = makeVisitorRole({ catalog, added: effective }),
  myRules = ["*"],
}: {
  rules: string[];
  effective?: string[];
  catalog?: typeof TEST_CATALOG;
  role?: RoleDto;
  myRules?: string[];
}) {
  harness.hold(rules);
  harness.setApi("auth.api", {
    useSession: () => ({ data: { user: { id: "me" } }, isPending: false }),
  });
  harness.setQueryData({
    "auth.getCapabilities": catalog,
    "auth.getMyAccessRules": { accessRules: myRules, isInAnyTeam: false },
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
      <GuestAccessTab roles={[role]} canReadRoles />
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

  describe("with the defaults of a fresh instance", () => {
    const fresh = {
      rules: [MANAGE_ROLES],
      catalog: VISITOR_CATALOG,
      role: makeVisitorRole({ extraRules: VISITOR_DEFAULTS }),
    };

    it("says what is open, not that visitors only see the sign-in page", () => {
      renderTab(fresh);
      expect(
        screen().getByRole("radio", { name: /^Published pages only/ }).getAttribute("aria-checked"),
      ).toBe("true");
      expectPresent(screen().getByText("View published status pages"));
      expectPresent(screen().getByText("View public dashboards"));
      expect(screen().queryByText("View systems")).toBeNull();
      expect(screen().queryByText(/Status pages you published stay published/)).toBeNull();
    });

    it("takes all of it away with Nothing, and says so before saving", async () => {
      renderTab(fresh);
      expectPresent(
        screen().getByText(/also closes published status pages, public dashboards and wall screens/),
      );
      fireEvent.click(screen().getByRole("radio", { name: /^Nothing/ }));
      expectPresent(screen().getByText(/only people who are signed in can open them/));
      expect(screen().queryByText("View published status pages")).toBeNull();

      fireEvent.click(screen().getByRole("button", { name: "Save changes" }));
      const dialog = within(await screen().findByRole("dialog"));
      fireEvent.click(dialog.getByRole("button", { name: "Save changes" }));
      await waitFor(() => expect(harness.calls).toHaveLength(1));
      expect(harness.calls[0]).toMatchObject({
        procedure: "updateCustomRole",
        input: { id: "anonymous", addedCapabilities: [], extraRules: [] },
      });
    });

    it("keeps them when choosing yourself, each with its own tick", () => {
      renderTab(fresh);
      fireEvent.click(screen().getByRole("radio", { name: /^Choose yourself/ }));
      expectDisabled(screen().getByRole("button", { name: "No changes" }));
      expectPresent(screen().getByText('Without "View systems".'));
    });

    it("does not offer a single rule the administrator does not have", () => {
      renderTab({
        ...fresh,
        role: makeVisitorRole({ added: ["incident.view"] }),
        myRules: ["incident.view.rule"],
      });
      expectPresent(screen().getByText(/you do not have "View public dashboards" yourself/));
    });
  });
});
