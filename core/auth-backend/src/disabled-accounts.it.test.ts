/**
 * A disabled account through the real plugin on REAL Postgres: every kind of
 * credential is refused, and enabling brings back all but the sessions.
 *
 * Gated behind `CHECKSTACK_IT=1`; connection from `CHECKSTACK_IT_PG_URL`.
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { createHash } from "node:crypto";
import { call } from "@orpc/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { mcpOAuthSettings } from "@checkstack/auth-common";
import type { RealUser } from "@checkstack/backend-api";
import { createMockRpcContext, isIntegrationEnabled } from "@checkstack/test-utils-backend";
import { PASSWORD, startAuthServer } from "./auth-server.test-utils";
import { CREDENTIAL_KINDS, DISABLED_ACCOUNT_MESSAGE, type CredentialKind } from "./disabled-accounts";
import { ADMIN_ROLE_ID } from "./role-ids";
import * as schema from "./schema";

/** A new principal credential kind has to be listed with the others. */
const PRINCIPAL_CREDENTIALS: Record<NonNullable<RealUser["credential"]>["kind"], CredentialKind> = {
  "personal-access-token": "personal-access-token",
  "oauth-token": "oauth-access-token",
};

const REDIRECT = "http://127.0.0.1:9123/callback";
const VERIFIER = "a-code-verifier-that-is-long-enough-for-pkce-0123456789";
const tokenSchema = z.object({ access_token: z.string(), refresh_token: z.string() });

describe.skipIf(!isIntegrationEnabled())("a disabled account", () => {
  let server: Awaited<ReturnType<typeof startAuthServer>>;
  const asUser = (id: string, accessRules: string[] = ["*"], roles = [ADMIN_ROLE_ID]) =>
    createMockRpcContext({ user: { type: "user", id, accessRules, roles } });
  const boss = () => asUser("boss");
  const service = (pluginId = "auth-ldap") =>
    createMockRpcContext({ user: { type: "service", pluginId } });
  const setDisabled = (userId: string, disabled: boolean, context = boss()) =>
    call(server.router().setUserDisabled, { userId, disabled }, { context });

  beforeAll(async () => {
    server = await startAuthServer();
    await server.settings.update({
      def: mcpOAuthSettings,
      patch: { enabled: true, allowDynamicClientRegistration: true },
    });
    await server.restart();
    await server.addUser({ id: "boss" });
    await server.db.insert(schema.userRole).values({ userId: "boss", roleId: ADMIN_ROLE_ID });
  });
  afterAll(async () => {
    await server?.stop();
  });

  /** An AI tool: register, approve and (unless `codeOnly`) exchange the code. */
  const connect = async (cookie: string) => {
    const scope = "openid offline_access checkstack:read checkstack:write:none";
    // A client with a secret, which introspection needs.
    const registered = await server.request({
      path: "/oauth2/register",
      cookie,
      body: { client_name: "Tool", redirect_uris: [REDIRECT], scope },
    });
    const { client_id, client_secret } = z
      .object({ client_id: z.string(), client_secret: z.string() })
      .parse(await registered.json());
    const headers = {
      authorization: `Basic ${Buffer.from(`${client_id}:${client_secret}`).toString("base64")}`,
    };
    const code = async () => {
      const query = new URLSearchParams({
        response_type: "code",
        client_id,
        redirect_uri: REDIRECT,
        scope,
        state: "s",
        prompt: "consent",
        code_challenge: createHash("sha256").update(VERIFIER).digest("base64url"),
        code_challenge_method: "S256",
      });
      const authorize = await server.request({ path: `/oauth2/authorize?${query}`, cookie });
      const consentAt = new URL(authorize.headers.get("location") ?? "", "https://checkstack.example");
      const consent = await server.request({
        path: "/oauth2/consent",
        cookie,
        body: { accept: true, scope, oauth_query: consentAt.search.slice(1) },
      });
      const answer = z
        .object({ url: z.string().optional(), redirect_uri: z.string().optional() })
        .parse(await consent.json());
      return new URL(answer.url ?? answer.redirect_uri ?? "").searchParams.get("code")!;
    };
    const exchange = (value: string) =>
      server.formRequest({
        path: "/oauth2/token",
        headers,
        fields: {
          grant_type: "authorization_code",
          code: value,
          client_id,
          redirect_uri: REDIRECT,
          code_verifier: VERIFIER,
        },
      });
    const refresh = (token: string) =>
      server.formRequest({
        path: "/oauth2/token",
        headers,
        fields: { grant_type: "refresh_token", refresh_token: token, client_id },
      });
    const tokens = tokenSchema.parse(await (await exchange(await code())).json());
    const introspect = () =>
      server.formRequest({
        path: "/oauth2/introspect",
        headers,
        fields: { token: tokens.access_token },
      });
    return { tokens, code, exchange, refresh, introspect };
  };

  it("refuses every kind of credential, and enabling restores all but the sessions", async () => {
    await server.addUser({ id: "dana" });
    await server.addUser({ id: "dir", provider: "ldap" });
    const cookie = await server.signIn({ id: "dana" });
    const tool = await connect(cookie);
    const unusedCode = await tool.code();
    const { token } = await call(
      server.router().createPersonalAccessToken,
      { name: "ci", expiresInDays: 30 },
      { context: asUser("dana", [], []) },
    );
    const bearer = (value: string) => server.principalOf({ authorization: `Bearer ${value}` });
    const userinfo = () =>
      server.request({
        path: "/oauth2/userinfo",
        headers: { authorization: `Bearer ${tool.tokens.access_token}` },
      });
    const directory = () =>
      call(
        server.router().upsertExternalUser,
        { email: "dir@example.com", name: "Renamed", providerId: "ldap", accountId: "dir", password: "x", autoUpdateUser: true },
        { context: service() },
      );
    const session = (userId: string) =>
      call(server.router().createSession, { userId }, { context: service() });
    const principal = () =>
      call(server.router().enrichUserPrincipal, { userId: "dana" }, { context: service("automation") });

    for (const value of [token, tool.tokens.access_token]) {
      expect(await bearer(value)).toMatchObject({ id: "dana" });
    }

    expect(await (await tool.introspect()).json()).toMatchObject({ active: true });
    await setDisabled("dana", true);
    await setDisabled("dir", true);

    const refused: Record<CredentialKind, () => Promise<void>> = {
      password: async () => {
        await expect(server.signIn({ id: "dana" })).rejects.toThrow(DISABLED_ACCOUNT_MESSAGE);
        // Without the password nothing is said about the account.
        await expect(server.signIn({ id: "dana", password: `${PASSWORD}x` })).rejects.toThrow(
          /Invalid email or password/,
        );
      },
      "external-directory": async () => {
        await expect(directory()).rejects.toMatchObject({ message: DISABLED_ACCOUNT_MESSAGE });
        const [row] = await server.db.select().from(schema.user).where(eq(schema.user.id, "dir"));
        expect(row).toMatchObject({ name: "dir" });
        expect(row?.disabledAt).not.toBeNull();
      },
      // A provider callback, like the directory bridge, only reaches a session
      // through better-auth's session hook.
      "social-oauth": async () => {
        await expect(session("dana")).rejects.toThrow();
      },
      "browser-session": async () => {
        expect(await server.whoIs(cookie)).toBeUndefined();
        const answer = await server.request({ path: "/get-session", cookie });
        expect(await answer.text()).not.toContain("dana@example.com");
        expect(
          await server.db.select().from(schema.session).where(eq(schema.session.userId, "dana")),
        ).toEqual([]);
      },
      "personal-access-token": async () => {
        expect(await bearer(token)).toBeUndefined();
      },
      "oauth-access-token": async () => {
        expect(await bearer(tool.tokens.access_token)).toBeUndefined();
      },
      "oauth-authorization-code": async () => {
        expect((await tool.exchange(unusedCode)).ok).toBe(false);
      },
      "oauth-refresh-token": async () => {
        expect((await tool.refresh(tool.tokens.refresh_token)).ok).toBe(false);
      },
      "oauth-userinfo": async () => {
        expect((await userinfo()).ok).toBe(false);
      },
      "oauth-introspection": async () => {
        expect(await (await tool.introspect()).json()).toMatchObject({ active: false });
      },
      "user-principal": async () => {
        expect(await principal()).toBeNull();
      },
    };
    for (const kind of CREDENTIAL_KINDS) await refused[kind]();
    expect(Object.values(PRINCIPAL_CREDENTIALS).every((kind) => kind in refused)).toBe(true);

    await setDisabled("dana", false);
    expect(await (await tool.introspect()).json()).toMatchObject({ active: true });
    expect(await bearer(token)).toMatchObject({ id: "dana" });
    expect(await bearer(tool.tokens.access_token)).toMatchObject({ id: "dana" });
    expect((await userinfo()).status).toBe(200);
    expect((await tool.refresh(tool.tokens.refresh_token)).status).toBe(200);
    expect(await server.whoIs(cookie)).toBeUndefined();
    await server.signIn({ id: "dana" });
  });

  it("keeps a disabled account out of pickers and deliveries, and says who did it", async () => {
    await server.addUser({ id: "gone" });
    await setDisabled("gone", true);
    const users = (includeDisabled?: boolean) =>
      call(server.router().getUsers, { query: "gone", includeDisabled }, { context: boss() });
    expect(await users()).toEqual([]);
    expect(await users(true)).toMatchObject([{ id: "gone", disabled: true }]);
    expect(
      await call(server.router().searchUsers, { query: "gone" }, { context: boss() }),
    ).toEqual([]);
    const byId = (pluginId: string) =>
      call(server.router().getUserById, { userId: "gone" }, { context: service(pluginId) });
    expect(await byId("notification")).toBeUndefined();
    expect(await byId("incident")).toMatchObject({ id: "gone" });
    const audit = await server.db
      .select()
      .from(schema.identityAuditEvent)
      .where(eq(schema.identityAuditEvent.targetUserId, "gone"));
    expect(audit).toMatchObject([{ action: "user-disabled", actorId: "boss" }]);
  });

  it("never disables yourself or the last administrator, and only an administrator touches one", async () => {
    await expect(setDisabled("boss", true)).rejects.toMatchObject({ code: "FORBIDDEN" });
    const helper = () => asUser("helper", ["auth.users.manage"], ["support"]);
    await expect(setDisabled("boss", true, helper())).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(setDisabled("boss", true, asUser("other"))).rejects.toThrow(/last administrator/);
    await expect(
      call(server.router().revokeUserAccessTokens, { userId: "boss" }, { context: helper() }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });

    // A second administrator may be disabled, and then no longer counts.
    await server.addUser({ id: "second" });
    await server.db.insert(schema.userRole).values({ userId: "second", roleId: ADMIN_ROLE_ID });
    await setDisabled("second", true);
    await expect(setDisabled("boss", true, asUser("other"))).rejects.toThrow(/last administrator/);
    await setDisabled("second", false);
    await Promise.allSettled([
      setDisabled("boss", true, asUser("second")),
      setDisabled("second", true, boss()),
    ]);
    const enabled = await server.db.select().from(schema.user).where(eq(schema.user.id, "boss"));
    const other = await server.db.select().from(schema.user).where(eq(schema.user.id, "second"));
    expect([enabled[0], other[0]].filter((row) => !row?.disabledAt)).toHaveLength(1);
    await server.db.update(schema.user).set({ disabledAt: null }).where(eq(schema.user.id, "boss"));
  });

  it("lists and revokes another user's API tokens", async () => {
    await server.addUser({ id: "erin" });
    const create = (name: string) =>
      call(
        server.router().createPersonalAccessToken,
        { name, expiresInDays: 30 },
        { context: asUser("erin", [], []) },
      );
    const first = await create("one");
    const second = await create("two");
    const list = () =>
      call(server.router().listUserAccessTokens, { userId: "erin" }, { context: boss() });
    expect(JSON.stringify(await list())).not.toContain(first.token);
    await expect(
      call(server.router().listUserAccessTokens, { userId: "erin" }, { context: asUser("erin", [], []) }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });

    const revoke = (tokenId?: string) =>
      call(server.router().revokeUserAccessTokens, { userId: "erin", tokenId }, { context: boss() });
    expect(await revoke(first.personalAccessToken.id)).toEqual({ revoked: 1 });
    expect(await server.principalOf({ authorization: `Bearer ${first.token}` })).toBeUndefined();
    expect(await server.principalOf({ authorization: `Bearer ${second.token}` })).toMatchObject({ id: "erin" });
    expect(await revoke()).toEqual({ revoked: 1 });
    expect(await server.principalOf({ authorization: `Bearer ${second.token}` })).toBeUndefined();
    const audit = await server.db
      .select()
      .from(schema.identityAuditEvent)
      .where(eq(schema.identityAuditEvent.targetUserId, "erin"));
    expect(audit.map((row) => row.action)).toEqual(["user-access-revoked", "user-access-revoked"]);
  });
});
