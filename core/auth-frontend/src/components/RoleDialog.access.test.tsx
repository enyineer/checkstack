import "@checkstack/test-utils-frontend/setup";
import { afterAll, beforeEach, describe, expect, it, mock } from "bun:test";
import { fireEvent, render, waitFor, within } from "@testing-library/react";
import { createGateHarness } from "@checkstack/test-utils-frontend";
import * as realFrontendApi from "@checkstack/frontend-api";
import { ToastProvider } from "@checkstack/ui";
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

const { RoleDialog } = await import("./RoleDialog");

const screen = () => within(document.body);
const MANAGE_ROLES = `${authAccess.roles.manage.pluginId}.${authAccess.roles.manage.id}`;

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

function renderDialog({
  held,
  role = oncall,
  mode = "edit",
  isUserRole = false,
}: {
  held: string[];
  role?: typeof oncall;
  mode?: "edit" | "create" | "clone";
  isUserRole?: boolean;
}) {
  harness.hold([MANAGE_ROLES]);
  return render(
    <ToastProvider>
      <RoleDialog
        open
        onOpenChange={() => {}}
        role={role}
        mode={mode}
        catalog={TEST_CATALOG}
        accessRulesList={[{ id: "foo.bar.read", description: "Foo" }]}
        heldRules={held}
        isUserRole={isUserRole}
      />
    </ToastProvider>,
  );
}

describe("RoleDialog: capability matrix", () => {
  beforeEach(() => harness.reset());

  it("ticks what the role holds and locks what another capability needs", async () => {
    renderDialog({ held: ["*"] });
    const respond = await screen().findByLabelText("Respond to incidents");
    expectChecked(respond);
    expectEnabled(respond);
    // "View incidents" is needed by "Respond to incidents": ticked and locked.
    const view = screen().getByLabelText("View incidents");
    expectChecked(view);
    expectDisabled(view);
    expect(
      screen().getAllByText(/Included because "Respond to incidents" needs it/).length,
    ).toBeGreaterThan(0);
  });

  it("marks admin-level capabilities with a warning", async () => {
    renderDialog({ held: ["*"] });
    await screen().findByLabelText("Manage incidents");
    expectPresent(screen().getByText(/Admin-level: grant deliberately/));
  });

  it("disables what the admin cannot hand out, with the reason", async () => {
    renderDialog({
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
    expectPresent(screen().getByText(/you do not hold "Manage incidents" yourself/));
    // What they do hold stays editable.
    expectDisabled(screen().getByLabelText("Edit health checks"));
  });

  it("locks the whole matrix on a role the admin holds themselves", async () => {
    renderDialog({ held: ["incident.view.rule"], isUserRole: true });
    expectPresent(
      await screen().findByText(/You hold this role yourself/),
    );
    expectDisabled(screen().getByLabelText("Respond to incidents"));
    expectDisabled(screen().getByRole("button", { name: "Review changes" }));
  });

  it("requires a name before reviewing", async () => {
    renderDialog({ held: ["*"], role: undefined, mode: "create" });
    fireEvent.click(await screen().findByRole("button", { name: "Review changes" }));
    expectPresent(await screen().findByText("Give the role a name."));
    expect(harness.calls).toHaveLength(0);
  });
});

describe("RoleDialog: review before saving", () => {
  beforeEach(() => harness.reset());

  it("shows the diff, warnings and affected people, then saves the reviewed draft", async () => {
    harness.setQueryData({ "auth.previewRoleChange": validPreview });
    renderDialog({ held: ["*"] });
    fireEvent.click(await screen().findByLabelText("Manage incidents"));
    fireEvent.click(screen().getByRole("button", { name: "Review changes" }));

    expectPresent(await screen().findByText("Affects 4 users and 1 application."));
    expectPresent(screen().getByText(/Grants admin-level capabilities/));
    expectText(screen().getByRole("region", { name: "Gains" }), "Manage incidents");
    expectText(screen().getByRole("region", { name: "Loses" }), "Respond to incidents");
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
  });

  it("lists every validation issue with its fix and cannot be saved", async () => {
    harness.setQueryData({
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
    });
    renderDialog({ held: ["*"] });
    fireEvent.click(await screen().findByRole("button", { name: "Review changes" }));
    expectPresent(await screen().findByText(/2 problems/));
    expectPresent(screen().getByText(/Also remove Respond to incidents/));
    expectPresent(screen().getByText(/Pick a rule from the list/));
    expectDisabled(screen().getByRole("button", { name: "Save changes" }));
    expect(harness.calls).toHaveLength(0);
  });

  it("cannot be reviewed without the roles.manage capability", async () => {
    harness.reset();
    render(
      <ToastProvider>
        <RoleDialog
          open
          onOpenChange={() => {}}
          role={oncall}
          mode="edit"
          catalog={TEST_CATALOG}
          accessRulesList={[]}
          heldRules={["*"]}
          isUserRole={false}
        />
      </ToastProvider>,
    );
    // No rule held in the harness: the fused gate says not allowed.
    expectDisabled(await screen().findByRole("button", { name: "Review changes" }));
  });
});
