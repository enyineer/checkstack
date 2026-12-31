/**
 * What only the real wiring shows about accounts, teams and roles: the real
 * auth plugin on REAL Postgres.
 *
 * Gated behind `CHECKSTACK_IT=1`; connection from `CHECKSTACK_IT_PG_URL`.
 */
import { afterAll, beforeAll, describe, expect, it, mock } from "bun:test";
import { call } from "@orpc/server";
import { eq } from "drizzle-orm";
import { coreHooks } from "@checkstack/backend-api";
import { authGrantHooks, mcpOAuthSettings } from "@checkstack/auth-common";
import {
  createMockRpcContext,
  isIntegrationEnabled,
} from "@checkstack/test-utils-backend";
import { startAuthServer } from "./auth-server.test-utils";
import { RoleMembershipStore } from "./role-membership-store";
import { ADMIN_ROLE_ID } from "./role-ids";
import * as schema from "./schema";

describe.skipIf(!isIntegrationEnabled())("accounts, teams and roles", () => {
  let server: Awaited<ReturnType<typeof startAuthServer>>;
  const boss = () =>
    createMockRpcContext({
      user: { type: "user", id: "boss", accessRules: ["*"], roles: [ADMIN_ROLE_ID] },
    });
  const service = () =>
    createMockRpcContext({ user: { type: "service", pluginId: "auth-ldap" } });
  const userRow = async (id: string) =>
    (await server.db.select().from(schema.user).where(eq(schema.user.id, id)))[0];

  const accessRules = [{ id: "demo.thing.read", description: "See things" }];

  beforeAll(async () => {
    server = await startAuthServer({ accessRules });
    await server.addUser({ id: "boss" });
    await server.db.insert(schema.userRole).values({ userId: "boss", roleId: ADMIN_ROLE_ID });
  });
  afterAll(async () => {
    await server?.stop();
  });

  it("takes the new address from the directory, unless another account has it", async () => {
    await server.addUser({ id: "mover", provider: "ldap" });
    await server.addUser({ id: "settled" });
    const signIn = (email: string) =>
      call(
        server.router().upsertExternalUser,
        { email, name: "Mover", providerId: "ldap", accountId: "mover", password: "x", autoUpdateUser: true },
        { context: service() },
      );

    await signIn("married@example.com");
    expect(await userRow("mover")).toMatchObject({ email: "married@example.com", emailVerified: true });
    await signIn("SETTLED@example.com");
    expect(await userRow("mover")).toMatchObject({ email: "married@example.com" });
  });

  it("answers an application with its own rules and teams", async () => {
    const result = await call(server.router().getMyAccessRules, undefined, {
      context: createMockRpcContext({
        user: { type: "application", id: "ci", name: "CI", accessRules: ["demo.thing.read"], teamIds: ["t"] },
      }),
    });
    expect(result).toEqual({ accessRules: ["demo.thing.read"], isInAnyTeam: true, managesAnyTeam: false });
  });

  it("refuses a create grant for a team that does not exist", async () => {
    await expect(
      call(
        server.router().setCreateGrant,
        { objectType: "auth.team", teamId: "gone", allowed: true },
        { context: boss() },
      ),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("records the deletion of a user and of a team in the same transaction", async () => {
    await server.addUser({ id: "leaver" });
    const now = new Date();
    await server.db.insert(schema.team).values({ id: "doomed", name: "Doomed", createdAt: now, updatedAt: now });
    const context = boss();
    const emitted = mock(async (_args: { hook: unknown; payload: unknown; tx?: unknown }) => {});
    context.emitHook = emitted as never;

    await call(server.router().deleteUser, { id: "leaver" }, { context });
    await call(server.router().deleteTeam, { id: "doomed" }, { context });

    for (const hook of [coreHooks.userDeleted, authGrantHooks.teamDeleted]) {
      expect(hook.outbox).toBe(true);
      const sent = emitted.mock.calls.map(([args]) => args).find((args) => args.hook === hook);
      expect(sent?.tx).toBeDefined();
    }
  });

  it("applies the same directory roles twice at once without failing", async () => {
    for (let round = 0; round < 10; round += 1) {
      const userId = `twice-${round}`;
      await server.addUser({ id: userId });
      const sync = () =>
        new RoleMembershipStore(server.db, server.authCache).syncUserRoles({
          userId,
          addRoleIds: [ADMIN_ROLE_ID],
          removeRoleIds: [],
        });
      await Promise.all([sync(), sync(), sync()]);
    }
  });

  it("keeps the roles and what must happen with them together", async () => {
    await server.addUser({ id: "joiner" });
    const store = new RoleMembershipStore(server.db, server.authCache);
    await expect(
      store.syncUserRoles({
        userId: "joiner",
        addRoleIds: [ADMIN_ROLE_ID],
        removeRoleIds: [],
        onRolesAdded: async () => {
          throw new Error("takeover failed");
        },
      }),
    ).rejects.toThrow("takeover failed");
    expect(
      await server.db.select().from(schema.userRole).where(eq(schema.userRole.userId, "joiner")),
    ).toEqual([]);
  });

  it("accepts a rule registered later as an OAuth scope", async () => {
    const register = async () =>
      (
        await server.request({
          path: "/oauth2/register",
          body: {
            client_name: "Tool",
            redirect_uris: ["http://127.0.0.1:9123/callback"],
            token_endpoint_auth_method: "none",
            scope: "late.thing.read",
          },
        })
      ).ok;
    await server.settings.update({
      def: mcpOAuthSettings,
      patch: { enabled: true, allowDynamicClientRegistration: true },
    });
    await server.restart();
    expect(await register()).toBe(false);

    // A plugin that initializes after auth; then the platform is ready.
    accessRules.push({ id: "late.thing.read", description: "See late things" });
    await server.plugin().afterPluginsReady();
    expect(await register()).toBe(true);
  });
});
