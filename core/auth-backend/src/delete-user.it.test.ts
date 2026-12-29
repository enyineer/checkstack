/**
 * Deleting a user works whatever refers to them, and ends their access at once:
 * the real auth plugin on REAL Postgres.
 *
 * Gated behind `CHECKSTACK_IT=1`; connection from `CHECKSTACK_IT_PG_URL`.
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { call } from "@orpc/server";
import { eq, sql } from "drizzle-orm";
import {
  createMockRpcContext,
  isIntegrationEnabled,
} from "@checkstack/test-utils-backend";
import { startAuthServer } from "./auth-server.test-utils";
import { ADMIN_ROLE_ID } from "./role-ids";
import * as schema from "./schema";

describe.skipIf(!isIntegrationEnabled())("deleting a user", () => {
  let server: Awaited<ReturnType<typeof startAuthServer>>;
  const boss = {
    context: createMockRpcContext({
      user: { type: "user", id: "boss", accessRules: ["*"], roles: [ADMIN_ROLE_ID] },
    }),
  };

  beforeAll(async () => {
    server = await startAuthServer();
    await server.addUser({ id: "boss" });
    await server.db.insert(schema.userRole).values({ userId: "boss", roleId: ADMIN_ROLE_ID });
  });
  afterAll(async () => {
    await server?.stop();
  });

  it("works with a row in every table that refers to a user", async () => {
    const { db } = server;
    await server.addUser({ id: "leaver" });
    await server.signIn({ id: "leaver" });
    const now = new Date();
    const userId = "leaver";
    await db.insert(schema.userRole).values({ userId, roleId: "viewer" }).onConflictDoNothing();
    await db.insert(schema.application).values({
      id: "ci",
      name: "CI",
      secretHash: "hash",
      createdById: userId,
    });
    await db.insert(schema.personalAccessToken).values({
      id: "pat",
      userId,
      name: "script",
      prefix: "ckp_x",
      tokenHash: "hash",
      expiresAt: now,
    });
    await db.insert(schema.team).values({ id: "team", name: "Team", createdAt: now, updatedAt: now });
    await db.insert(schema.userTeam).values({ userId, teamId: "team" });
    await db.insert(schema.teamManager).values({ userId, teamId: "team" });
    await db.insert(schema.oauthClient).values({
      id: "c",
      clientId: "tool",
      userId,
      redirectUris: ["https://tool.example/cb"],
    });
    const grant = { clientId: "tool", userId, scopes: ["checkstack:read"], createdAt: now, expiresAt: now };
    await db.insert(schema.oauthConsent).values({ id: "consent", ...grant, updatedAt: now });
    await db.insert(schema.oauthRefreshToken).values({ id: "refresh", token: "r", ...grant });
    await db.insert(schema.oauthAccessToken).values({ id: "access", token: "a", ...grant });
    await db.insert(schema.accountLinkRequest).values({
      id: "request",
      providerId: "saml",
      accountId: "x",
      assertedEmail: "leaver@example.com",
      targetUserId: userId,
      status: "pending",
      createdAt: now,
      updatedAt: now,
      expiresAt: now,
    });
    await db.insert(schema.accountLinkIntent).values({
      tokenHash: "t",
      userId,
      providerId: "saml",
      createdAt: now,
      expiresAt: now,
    });

    // Every foreign key to `user`: a new one without a row above fails here.
    const references = await db.execute<{ table: string; column: string }>(sql`
      SELECT c.conrelid::regclass::text AS "table", a.attname AS "column"
      FROM pg_constraint c
      JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
      WHERE c.contype = 'f' AND c.confrelid = '"user"'::regclass`);
    expect(references.rows.length).toBeGreaterThan(10);
    for (const { table, column } of references.rows) {
      const { rows } = await db.execute(
        sql`SELECT 1 FROM ${sql.raw(table)} WHERE ${sql.identifier(column)} = ${userId}`,
      );
      expect(`${table}: ${rows.length > 0}`).toBe(`${table}: true`);
    }

    await call(server.router().deleteUser, { id: userId }, boss);

    expect(await db.select().from(schema.user).where(eq(schema.user.id, userId))).toEqual([]);
    expect(await db.select().from(schema.oauthClient)).toEqual([]);
    // The API application keeps working for whoever uses it.
    const [application] = await db.select().from(schema.application);
    expect(application).toMatchObject({ id: "ci", createdById: "boss" });
  });

  it("signs their browser out and forgets their roles at once", async () => {
    await server.addUser({ id: "rogue" });
    await server.db.insert(schema.userRole).values({ userId: "rogue", roleId: ADMIN_ROLE_ID });
    const cookie = await server.signIn({ id: "rogue" });
    expect(await server.whoIs(cookie)).toMatchObject({ id: "rogue", roles: [ADMIN_ROLE_ID] });

    await call(server.router().deleteUser, { id: "rogue" }, boss);

    expect(await server.whoIs(cookie)).toBeUndefined();
    expect(await server.authCache.resolveUserRoles({ userId: "rogue", loadRoles: async () => [] })).toEqual([]);
  });
});
