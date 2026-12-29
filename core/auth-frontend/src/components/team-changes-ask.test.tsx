import "@checkstack/test-utils-frontend/setup";
import { afterAll, afterEach, beforeEach, describe, expect, it, mock } from "bun:test";
import { cleanup, fireEvent, render, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { createGateHarness, TestQueryProvider } from "@checkstack/test-utils-frontend";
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
    <TestQueryProvider>
      <MemoryRouter>
        <ToastProvider>
          <ConfirmProvider>
            <PageLayout title="Access">{ui}</PageLayout>
          </ConfirmProvider>
        </ToastProvider>
      </MemoryRouter>
    </TestQueryProvider>,
  );

const { TeamSystemsSection } = await import("./TeamSystemsSection");
const { TeamApplicationsSection } = await import("./TeamApplicationsSection");
const { TeamMembersSection } = await import("./TeamMembersSection");
const { TeamResourceGrantsEditor } = await import("./TeamResourceGrantsEditor");
const { TeamCreateGrantsEditor } = await import("./TeamCreateGrantsEditor");
const { TeamAccessEditor } = await import("./TeamAccessEditor");

const team = { teamId: "t1", teamName: "Payments", memberCount: 5 };

/** Nothing was sent, the question reads right, and only its button sends. */
async function asksThenSends({
  title,
  effect,
  button,
  procedure,
}: {
  title: string;
  effect: string;
  button: string;
  procedure: string;
}) {
  expectPresent(await screen().findByText(title));
  expect(screen().getByRole("dialog").textContent).toContain(effect);
  expect(harness.calls).toHaveLength(0);
  fireEvent.click(within(screen().getByRole("dialog")).getByRole("button", { name: button }));
  await waitFor(() => expect(harness.calls.map((call) => call.procedure)).toEqual([procedure]));
}

describe("a team's access never changes without a question that says who loses what", () => {
  beforeEach(() => harness.reset());

  it("asks before a system is removed", async () => {
    holds(authAccess.teams.manage);
    show(
      <TeamSystemsSection
        {...team}
        parentType="catalog.system"
        systems={[{ objectType: "catalog.system", objectId: "s1", name: "checkout-api", role: "editor", deleted: false }]}
        callerInTeam
      />,
    );
    click("Remove checkout-api from this team");
    await asksThenSends({
      title: "Remove checkout-api from Payments?",
      effect: "Its 5 members can no longer change it or what is attached to it.",
      button: "Remove system",
      procedure: "removeRelation",
    });
  });

  it("adds that you lose access too when it is your own team", async () => {
    holds();
    harness.setQueryData({ "auth.listMyAccessibleResources": { accessibleIds: ["s1"] } });
    show(
      <TeamSystemsSection
        {...team}
        parentType="catalog.system"
        systems={[{ objectType: "catalog.system", objectId: "s1", name: "checkout-api", role: "owner", deleted: false }]}
        callerInTeam
      />,
    );
    click("Remove checkout-api from this team");
    expect((await screen().findByRole("dialog")).textContent).toContain(
      "You will lose access too.",
    );
  });

  it("asks before a person is removed or made a manager", async () => {
    const alex = { id: "u1", name: "Alex", email: "alex@example.com" };
    show(
      <TeamMembersSection
        teamId="t1"
        teamName="Payments"
        members={[alex]}
        managers={[]}
        canManageThisTeam
      />,
    );
    click("Make Alex a manager");
    expectPresent(await screen().findByText("Make Alex a team manager?"));
    click("Cancel");
    await waitFor(() => expect(screen().queryByRole("dialog")).toBeNull());
    click("Remove Alex from team");
    await asksThenSends({
      title: "Remove Alex from Payments?",
      effect: "They lose the access this team gives them.",
      button: "Remove member",
      procedure: "removeUserFromTeam",
    });
  });

  it("asks before an application is removed", async () => {
    show(
      <TeamApplicationsSection
        teamId="t1"
        teamName="Payments"
        applications={[{ id: "a1", name: "CI" }]}
        canManageThisTeam
      />,
    );
    click("Remove CI from team");
    await asksThenSends({
      title: "Remove CI from Payments?",
      effect: "the automations that run as it lose the access",
      button: "Remove application",
      procedure: "removeApplicationFromTeam",
    });
  });

  it("offers applications only to someone who may manage them and this team", async () => {
    harness.setQueryData({ "auth.getApplications": [{ id: "a2", name: "Deploy bot", roles: [] }] });
    const section = (canManageThisTeam: boolean) => (
      <TeamApplicationsSection
        teamId="t1"
        teamName="Payments"
        applications={[]}
        canManageThisTeam={canManageThisTeam}
      />
    );
    holds(authAccess.applications);
    show(section(true));
    expectPresent(await screen().findByLabelText("Add an application"));
    cleanup();
    show(section(false));
    expect(screen().queryByLabelText("Add an application")).toBeNull();
    cleanup();
    holds();
    show(section(true));
    expect(screen().queryByLabelText("Add an application")).toBeNull();
  });

  it("asks before something else is removed", async () => {
    harness.setQueryData({
      "auth.listSubjectRelations": {
        grants: [{ objectType: "secrets.secret", objectId: "x1", relation: "editor" }],
      },
      "auth.getResourceKinds": {
        kinds: [{ resourceType: "secrets.secret", label: "Secret", labelPlural: "Secrets", createCapable: true }],
      },
      "auth.resolveResourceNames": { names: { x1: "deploy-key" }, missing: [] },
    });
    show(<TeamResourceGrantsEditor {...team} canManage />);
    expectPresent(screen().getByText("Other things this team can change"));
    click("Remove deploy-key from this team");
    await asksThenSends({
      title: "Remove deploy-key from Payments?",
      effect: "Its 5 members can no longer change it.",
      button: "Remove secret",
      procedure: "removeRelation",
    });
  });

  it("stores what members may create only with Save changes, under a heading per area", async () => {
    harness.setQueryData({
      "auth.getResourceKinds": {
        kinds: [{ resourceType: "voice.flow", label: "Call flow", labelPlural: "Call flows", createCapable: true }],
      },
      "auth.listTeamCreateGrants": { resourceTypes: [] },
    });
    show(<TeamCreateGrantsEditor teamId="t1" canManage />);
    expectPresent(screen().getByText("What members may create"));
    // A lone kind has its heading too.
    expect(screen().getByRole("group").querySelector("p")).not.toBeNull();
    fireEvent.click(screen().getByRole("switch", { name: "Members may create Call flows" }));
    expect(harness.calls).toHaveLength(0);
    click("Save changes");
    await waitFor(() => expect(harness.calls).toHaveLength(1));
    expect(harness.calls[0]).toMatchObject({
      procedure: "setCreateGrant",
      input: { objectType: "voice.flow", teamId: "t1", allowed: true },
    });
  });

  it("asks before a team is removed from one thing and before it turns private", async () => {
    harness.setApi("auth.api", {
      useSession: () => ({ data: { user: { id: "me" } }, isPending: false }),
    });
    harness.setQueryData({
      "auth.listObjectRelations": {
        teams: [{ teamId: "t1", teamName: "Payments", relation: "owner" }],
        isPublic: true,
      },
      "auth.getTeams": [{ id: "t1", name: "Payments", memberCount: 5 }],
      "auth.listObjectRelationsBulk": { objects: [] },
      "auth.resolveResourceNames": { names: {}, missing: [] },
      "auth.canManageObjectAccess": { allowed: true },
      "auth.getMyTeams": { teams: [] },
    });
    show(
      <TeamAccessEditor
        resourceType="catalog.system"
        resourceId="s1"
        embedded
        attachedThingsFollow
        subject="this system"
      />,
    );
    fireEvent.click(screen().getByRole("switch", { name: "Private" }));
    expectPresent(await screen().findByText("Make this system private?"));
    expect(screen().getByRole("dialog").textContent).toContain(
      "Only Payments and administrators can see it. Everyone else loses access.",
    );
    click("Cancel");
    await waitFor(() => expect(screen().queryByRole("dialog")).toBeNull());
    click("Remove Payments");
    await asksThenSends({
      title: "Remove Payments from this system?",
      effect: "Its 5 members can no longer change it or what is attached to it.",
      button: "Remove team",
      procedure: "removeRelation",
    });
  });

  it("ends the privacy before the last team goes", async () => {
    harness.setApi("auth.api", {
      useSession: () => ({ data: { user: { id: "me" } }, isPending: false }),
    });
    harness.setQueryData({
      "auth.listObjectRelations": {
        teams: [{ teamId: "t1", teamName: "Payments", relation: "owner" }],
        isPublic: false,
      },
      "auth.getTeams": [{ id: "t1", name: "Payments", memberCount: 5 }],
      "auth.listObjectRelationsBulk": { objects: [] },
      "auth.resolveResourceNames": { names: {}, missing: [] },
      "auth.canManageObjectAccess": { allowed: true },
      "auth.getMyTeams": { teams: [] },
    });
    show(
      <TeamAccessEditor
        resourceType="catalog.system"
        resourceId="s1"
        embedded
        subject="this system"
      />,
    );
    click("Remove Payments");
    fireEvent.click(
      within(await screen().findByRole("dialog")).getByRole("button", { name: "Remove team" }),
    );
    await waitFor(() =>
      expect(harness.calls.map((call) => call.procedure)).toEqual([
        "setObjectPublic",
        "removeRelation",
      ]),
    );
    expect(harness.calls[0]?.input).toMatchObject({ isPublic: true });
  });

  it("sets the thing private again when the last team could not go", async () => {
    harness.setApi("auth.api", {
      useSession: () => ({ data: { user: { id: "me" } }, isPending: false }),
    });
    harness.setQueryData({
      "auth.listObjectRelations": {
        teams: [{ teamId: "t1", teamName: "Payments", relation: "owner" }],
        isPublic: false,
      },
      "auth.getTeams": [{ id: "t1", name: "Payments", memberCount: 5 }],
      "auth.listObjectRelationsBulk": { objects: [] },
      "auth.resolveResourceNames": { names: {}, missing: [] },
      "auth.canManageObjectAccess": { allowed: true },
      "auth.getMyTeams": { teams: [] },
    });
    harness.setMutationErrors({ "auth.removeRelation": new Error("still needed") });
    show(
      <TeamAccessEditor
        resourceType="catalog.system"
        resourceId="s1"
        embedded
        subject="this system"
      />,
    );
    click("Remove Payments");
    fireEvent.click(
      within(await screen().findByRole("dialog")).getByRole("button", { name: "Remove team" }),
    );
    await waitFor(() =>
      expect(harness.calls.map((call) => call.procedure)).toEqual([
        "setObjectPublic",
        "removeRelation",
        "setObjectPublic",
      ]),
    );
    expect(harness.calls[2]?.input).toMatchObject({ isPublic: false });
  });
});
