import "@checkstack/test-utils-frontend/setup";
import { afterAll, beforeEach, describe, expect, it, mock } from "bun:test";
import { cleanup, render, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { createGateHarness } from "@checkstack/test-utils-frontend";
import * as realFrontendApi from "@checkstack/frontend-api";
import { ConfirmProvider, ToastProvider } from "@checkstack/ui";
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

const { TeamAccessEditor } = await import("./TeamAccessEditor");

const screen = () => within(document.body);

function renderEditor({ canShare }: { canShare: boolean }) {
  harness.setApi("auth.api", {
    useSession: () => ({ data: { user: { id: "me" } }, isPending: false }),
  });
  harness.setQueryData({
    "auth.listObjectRelations": {
      teams: [
        { teamId: "t1", teamName: "Payments", relation: "responder" },
        { teamId: "t3", teamName: "Core", relation: "owner" },
      ],
      isPublic: true,
    },
    "auth.getTeams": [{ id: "t2", name: "Platform" }],
    "auth.listObjectRelationsBulk": { objects: [] },
      "auth.resolveResourceNames": { names: {}, missing: [] },
      "auth.canManageObjectAccess": { allowed: canShare },
    "auth.getMyTeams": { teams: [] },
  });
  return render(
    <ToastProvider>
<ConfirmProvider>
      <MemoryRouter>
        <TeamAccessEditor
          resourceType="catalog.system"
          resourceId="s1"
          embedded
          subject="this system"
        />
      </MemoryRouter>
    </ConfirmProvider>
</ToastProvider>,
  );
}

describe("TeamAccessEditor: sharing controls follow the share verdict", () => {
  beforeEach(() => {
    cleanup();
    harness.reset();
  });

  it("gives an Owner the add row, a role picker per team and the remove button", () => {
    renderEditor({ canShare: true });
    expectPresent(screen().queryByLabelText("Add a team"));
    expectPresent(screen().queryByLabelText("Role for the team you add"));
    expectPresent(screen().queryByLabelText("Role of Payments"));
    expectPresent(screen().queryByLabelText("Remove Payments"));
    expect(screen().queryByTestId("team-access-readonly-note")).toBeNull();
  });

  it("shows a non-owner the role as a badge and says who to ask", () => {
    renderEditor({ canShare: false });
    expect(screen().queryByLabelText("Add a team")).toBeNull();
    expect(screen().queryByLabelText("Role of Payments")).toBeNull();
    expect(screen().getAllByText("Responder").length).toBeGreaterThan(0);
    const note = screen().getByTestId("team-access-readonly-note");
    // Only an Owner can share, so the note points at the Owner team, not at the
    // Responder one.
    expect(note.textContent).toContain("Core");
    expect(note.textContent).not.toContain("Payments");
  });

  it("lists the teams of its systems first and never says there is no team", () => {
    harness.setApi("auth.api", {
      useSession: () => ({ data: { user: { id: "me" } }, isPending: false }),
    });
    harness.setQueryData({
      "auth.listObjectRelations": { teams: [], isPublic: true },
      "auth.listObjectRelationsBulk": {
        objects: [
          {
            objectId: "s1",
            isPublic: true,
            teams: [{ teamId: "t1", teamName: "Platform", relation: "owner" }],
          },
        ],
      },
      "auth.resolveResourceNames": { names: { s1: "postgres-primary" }, missing: [] },
      "auth.getTeams": [{ id: "t1", name: "Platform" }, { id: "t2", name: "Payments" }],
      "auth.canManageObjectAccess": { allowed: true },
      "auth.getMyTeams": { teams: [] },
    });
    render(
      <ToastProvider>
        <ConfirmProvider>
          <MemoryRouter>
            <TeamAccessEditor
              resourceType="incident.incident"
              resourceId="i1"
              expanded
              compact
              subject="this incident"
              inheritedFrom={{
                parentType: "catalog.system",
                parentIds: ["s1"],
                kind: "operational",
              }}
            />
          </MemoryRouter>
        </ConfirmProvider>
      </ToastProvider>,
    );
    expectPresent(screen().getByText("Who can manage this"));
    expectPresent(screen().getByText("Through postgres-primary: Platform (Owner)"));
    expectPresent(screen().getByText("Add another team"));
    expect(screen().queryByText(/No team/)).toBeNull();
    expect(document.body.textContent).not.toMatch(/resource|global/i);
  });
});
