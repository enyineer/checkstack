/**
 * Applications in teams, and who may create or use one: the real auth plugin on
 * REAL Postgres.
 *
 * Gated behind `CHECKSTACK_IT=1`; connection from `CHECKSTACK_IT_PG_URL`.
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { call } from "@orpc/server";
import { createMockRpcContext, isIntegrationEnabled } from "@checkstack/test-utils-backend";
import { startAuthServer } from "./auth-server.test-utils";
import { APPLICATIONS_ROLE_ID } from "./role-ids";
import * as schema from "./schema";

const APPLICATIONS = "auth.applications.manage";
const RULE = "incident.incident.manage";

describe.skipIf(!isIntegrationEnabled())("applications in teams (Postgres)", () => {
  let server: Awaited<ReturnType<typeof startAuthServer>>;
  const as = ({
    id,
    rules = [],
    teamIds = [],
  }: {
    id: string;
    rules?: string[];
    teamIds?: string[];
  }) => ({
    context: createMockRpcContext({
      user: { type: "user", id, accessRules: rules, roles: [], teamIds },
    }),
  });
  const admin = as({ id: "ada", rules: ["*"] });
  /** Manages team t1 and the applications, nothing else. */
  const manager = as({ id: "mia", rules: [APPLICATIONS], teamIds: ["t1"] });
  let appId: string;
  const teamsOf = async () =>
    (await call(server.router().enrichApplicationPrincipal, { applicationId: appId }, {
      context: createMockRpcContext({ user: { type: "service", pluginId: "automation" } }),
    }))?.teamIds;

  beforeAll(async () => {
    server = await startAuthServer();
    const now = new Date();
    for (const id of ["ada", "mia", "tom"]) await server.addUser({ id });
    for (const id of ["t1", "t2"]) {
      await server.db.insert(schema.team).values({ id, name: id, createdAt: now, updatedAt: now });
    }
    await server.db.insert(schema.teamManager).values({ teamId: "t1", userId: "mia" });
    const { application } = await call(server.router().createApplication, { name: "CI" }, admin);
    appId = application.id;
  });
  afterAll(async () => {
    await server?.stop();
  });

  it("gives an application the team's place, shows it, and takes it away", async () => {
    const router = server.router();
    await call(router.addApplicationToTeam, { teamId: "t1", applicationId: appId }, manager);
    await call(router.addApplicationToTeam, { teamId: "t1", applicationId: appId }, manager);
    expect(await teamsOf()).toEqual(["t1"]);
    expect((await call(router.getTeam, { teamId: "t1" }, admin))?.applications).toEqual([
      { id: appId, name: "CI" },
    ]);

    // Someone outside the team can neither run as it nor take over its key.
    const outsider = as({ id: "tom", rules: [APPLICATIONS] });
    expect(await call(router.getBindableApplications, {}, outsider)).toEqual([]);
    expect(await call(router.getBindableApplications, {}, manager)).toHaveLength(1);
    await expect(
      call(router.regenerateApplicationSecret, { id: appId }, outsider),
    ).rejects.toThrow("it is in a team you are not a member of");
    await call(router.regenerateApplicationSecret, { id: appId }, manager);

    await expect(
      call(router.removeApplicationFromTeam, { teamId: "t1", applicationId: appId }, outsider),
    ).rejects.toThrow("permission to manage this team");
    await call(router.removeApplicationFromTeam, { teamId: "t1", applicationId: appId }, manager);
    expect(await teamsOf()).toEqual([]);
  });

  it("refuses a team the caller does not manage, and what does not exist", async () => {
    const router = server.router();
    const add = (input: { teamId: string; applicationId: string }, caller = manager) =>
      call(router.addApplicationToTeam, input, caller);
    await expect(add({ teamId: "t2", applicationId: appId })).rejects.toThrow("permission to manage");
    await expect(add({ teamId: "gone", applicationId: appId }, admin)).rejects.toThrow("no longer exists");
    await expect(add({ teamId: "t1", applicationId: "gone" }, admin)).rejects.toThrow("no longer exists");
    expect(await teamsOf()).toEqual([]);
  });

  it("refuses an application that can do more than the caller", async () => {
    const router = server.router();
    await server.db.insert(schema.accessRule).values({ id: RULE }).onConflictDoNothing();
    await server.db
      .insert(schema.roleAccessRule)
      .values({ roleId: APPLICATIONS_ROLE_ID, accessRuleId: RULE });
    await expect(
      call(router.addApplicationToTeam, { teamId: "t1", applicationId: appId }, manager),
    ).rejects.toThrow(RULE);
    // The default role of a new application counts just the same.
    await expect(call(router.createApplication, { name: "Mine" }, manager)).rejects.toThrow(RULE);
    expect(await server.db.select().from(schema.application)).toHaveLength(1);
    const holder = as({ id: "mia", rules: [APPLICATIONS, RULE], teamIds: ["t1"] });
    await call(router.createApplication, { name: "Allowed" }, holder);
  });
});
