import "@checkstack/test-utils-frontend/setup";
import { afterEach, expect, it } from "bun:test";
import { act, cleanup, mockApi, renderPlugin } from "@checkstack/test-utils-frontend";
import { AuthApi } from "@checkstack/auth-common";
import { TeamDetailView } from "./TeamDetailView";

afterEach(cleanup);

it("keeps the team and says so when it could not be refreshed", async () => {
  let backendDown = false;
  const view = await renderPlugin({
    ui: (
      <TeamDetailView
        teamId="t1"
        canManageTeams
        isManagerOfTeam={false}
        callerInTeam={false}
        onBack={() => {}}
      />
    ),
    apis: [
      mockApi(AuthApi, {
        getTeam: async () => {
          if (backendDown) throw new Error("backend down");
          return {
            id: "t1",
            name: "Payments",
            description: null,
            members: [],
            managers: [],
            applications: [],
          };
        },
        listSubjectRelations: async () => ({ grants: [] }),
        getTeamCoverage: async () => ({ parentTypes: [], covers: [] }),
        getResourceKinds: async () => ({ kinds: [] }),
      }),
    ],
  });
  await view.findByText("Payments");
  expect(view.queryByText("Could not refresh the team.")).toBeNull();

  backendDown = true;
  await act(async () => {
    await view.refetchAll();
  });
  expect(await view.findByText("Could not refresh the team.")).toBeTruthy();
  expect(view.getByText("Payments")).toBeTruthy();
});
