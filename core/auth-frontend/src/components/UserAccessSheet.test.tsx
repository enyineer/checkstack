import "@checkstack/test-utils-frontend/setup";
import { afterAll, beforeEach, describe, expect, it, mock } from "bun:test";
import { render, within } from "@testing-library/react";
import { createGateHarness } from "@checkstack/test-utils-frontend";
import * as realFrontendApi from "@checkstack/frontend-api";
import {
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

const { UserAccessSheet } = await import("./access/UserAccessSheet");

const screen = () => within(document.body);

const roles = [
  makeRole({
    id: "viewer",
    name: "Viewer",
    kind: "preset",
    capabilities: { added: [], removed: [], effective: ["catalog.viewSystems", "incident.view"] },
  }),
  makeRole({
    id: "oncall",
    name: "On-call",
    capabilities: {
      added: [],
      removed: [],
      effective: ["catalog.viewSystems", "incident.view", "incident.respond"],
    },
  }),
];
const user = { id: "u1", name: "Ana", email: "ana@example.com", roles: ["viewer", "oncall"] };

describe("UserAccessSheet", () => {
  beforeEach(() => harness.reset());

  it("shows roles, effective capabilities by feature with their source, and teams", () => {
    harness.hold(["*"]);
    harness.setQueryData({
      "auth.getCapabilities": TEST_CATALOG,
      "auth.getTeams": [{ id: "t1", name: "Payments", memberCount: 2, isManager: false }],
      "auth.getTeam": {
        id: "t1",
        name: "Payments",
        members: [{ id: "u1", name: "Ana", email: "ana@example.com" }],
        managers: [],
      },
      "auth.listSubjectRelations": {
        grants: [{ objectType: "catalog.system", objectId: "s1", relation: "responder" }],
      },
      "auth.resolveResourceNames": { names: { s1: "Checkout" } },
    });
    render(
      <UserAccessSheet
        user={user}
        roles={roles}
        canReadRoles
        canReadTeams
        onClose={() => {}}
      />,
    );
    expectPresent(screen().getByText("What can this person do?", { exact: false }));
    expect(screen().getAllByText("On-call").length).toBeGreaterThan(0);
    // Capability grouped under its feature, with the roles that give it.
    expectPresent(screen().getByText("Respond to incidents"));
    expectPresent(screen().getByText("via On-call"));
    expect(screen().getAllByText("via Viewer, On-call").length).toBeGreaterThan(0);
    // The team and its role on a system.
    expectPresent(screen().getByText("Payments"));
    expectPresent(screen().getByText("Checkout"));
    expectPresent(screen().getByText("Responder"));
    expectPresent(screen().getByRole("region", { name: "Why?" }));
  });

  it("says Not in any team when the user belongs to no team, instead of an empty heading", () => {
    harness.setQueryData({
      "auth.getCapabilities": TEST_CATALOG,
      "auth.getTeams": [{ id: "t1", name: "Payments", memberCount: 1, isManager: false }],
      "auth.getTeam": {
        id: "t1",
        name: "Payments",
        members: [{ id: "someone-else", name: "Bo", email: "bo@example.com" }],
        managers: [],
      },
    });
    render(
      <UserAccessSheet user={user} roles={roles} canReadRoles canReadTeams onClose={() => {}} />,
    );
    const teams = within(screen().getByRole("region", { name: "Teams" }));
    expectPresent(teams.getByText("Not in any team."));
    expect(teams.queryByText("Payments")).toBeNull();
  });

  it("says Not in any team when no team exists at all", () => {
    harness.setQueryData({ "auth.getCapabilities": TEST_CATALOG, "auth.getTeams": [] });
    render(
      <UserAccessSheet user={user} roles={roles} canReadRoles canReadTeams onClose={() => {}} />,
    );
    expectPresent(
      within(screen().getByRole("region", { name: "Teams" })).getByText("Not in any team."),
    );
  });

  it("says so when the user holds no roles", () => {
    harness.setQueryData({ "auth.getCapabilities": TEST_CATALOG, "auth.getTeams": [] });
    render(
      <UserAccessSheet
        user={{ ...user, roles: [] }}
        roles={roles}
        canReadRoles
        canReadTeams
        onClose={() => {}}
      />,
    );
    expectPresent(
      within(screen().getByRole("region", { name: "Roles" })).getByText(/^No roles\./),
    );
  });

  it("shows a grant on a deleted object by type, never as a raw id", () => {
    harness.setQueryData({
      "auth.getCapabilities": TEST_CATALOG,
      "auth.getTeams": [{ id: "t1", name: "Payments", memberCount: 1, isManager: false }],
      "auth.getTeam": {
        id: "t1",
        name: "Payments",
        members: [{ id: "u1", name: "Ana", email: "ana@example.com" }],
        managers: [],
      },
      "auth.listSubjectRelations": {
        grants: [
          {
            objectType: "incident.incident",
            objectId: "23f227d4-240e-4c4c-ac80-7c3c96ecfe92",
            relation: "editor",
          },
        ],
      },
      "auth.resolveResourceNames": {
        names: {},
        missing: ["23f227d4-240e-4c4c-ac80-7c3c96ecfe92"],
      },
      "auth.getResourceKinds": {
        kinds: [
          {
            resourceType: "incident.incident",
            label: "Incident",
            labelPlural: "Incidents",
            pluginId: "incident",
            createCapable: true,
          },
        ],
      },
    });
    render(
      <UserAccessSheet user={user} roles={roles} canReadRoles canReadTeams onClose={() => {}} />,
    );
    const teams = within(screen().getByRole("region", { name: "Teams" }));
    expectPresent(teams.getByText("Deleted incident"));
    expectPresent(teams.getByText("Incidents"));
    expect(screen().queryByText(/23f227d4/)).toBeNull();
  });

  it("skips teams and capabilities the caller may not read", () => {
    render(
      <UserAccessSheet
        user={user}
        roles={roles}
        canReadRoles={false}
        canReadTeams={false}
        onClose={() => {}}
      />,
    );
    expect(screen().queryByRole("region", { name: "Teams" })).toBeNull();
    expect(screen().queryByRole("region", { name: "Why?" })).toBeNull();
    expectPresent(screen().getByText("Your role does not let you see this."));
  });
});
