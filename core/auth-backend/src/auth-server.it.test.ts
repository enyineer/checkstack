/**
 * What the auth plugin's own wiring decides, through the real plugin and its
 * real `/api/auth` endpoints on REAL Postgres.
 *
 * Gated behind `CHECKSTACK_IT=1`; connection from `CHECKSTACK_IT_PG_URL`.
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { mcpOAuthSettings, registrationSettings } from "@checkstack/auth-common";
import { isIntegrationEnabled } from "@checkstack/test-utils-backend";
import * as schema from "./schema";
import { PASSWORD, startAuthServer } from "./auth-server.test-utils";

type Server = Awaited<ReturnType<typeof startAuthServer>>;
const NEW_PASSWORD = "another long password";

/** Ask for a reset and return the token of the message, if one was sent. */
async function requestReset({ server, id }: { server: Server; id: string }) {
  const before = server.messages.length;
  const response = await server.request({
    path: "/request-password-reset",
    body: { email: `${id}@example.com` },
  });
  expect(response.status).toBe(200);
  await Bun.sleep(100);
  const message = server.messages[before];
  return message && new URL(message.url).searchParams.get("token");
}
const reset = ({ server, token, password = NEW_PASSWORD }: { server: Server; token: string; password?: string }) =>
  server.request({ path: "/reset-password", body: { token, newPassword: password } });

describe.skipIf(!isIntegrationEnabled())("the auth plugin (Postgres)", () => {
  let server: Server;
  beforeAll(async () => {
    server = await startAuthServer();
  });
  afterAll(async () => {
    await server?.stop();
  });

  const accountsOf = async (userId: string) =>
    (
      await server.db
        .select({ providerId: schema.account.providerId })
        .from(schema.account)
        .where(eq(schema.account.userId, userId))
    )
      .map((row) => row.providerId)
      .toSorted();
  const allowPasswords = (allowPasswordForProviderUsers: boolean) =>
    server.settings.update({ def: registrationSettings, patch: { allowPasswordForProviderUsers } });

  it("a password reset ends sessions at once, and connected tools and tokens with them", async () => {
    await server.addUser({ id: "alex" });
    await server.addUser({ id: "colleague" });
    const cookie = await server.signIn({ id: "alex" });
    expect(await server.whoIs(cookie)).toMatchObject({ id: "alex" });
    const now = new Date();
    const later = new Date(now.getTime() + 3_600_000);
    await server.db.insert(schema.personalAccessToken).values({
      id: "pat-1",
      userId: "alex",
      name: "script",
      prefix: "ckp_x",
      tokenHash: "hash",
      expiresAt: later,
    });
    await server.db.insert(schema.oauthClient).values({
      id: "client-row",
      clientId: "alex-tool",
      userId: "alex",
      redirectUris: ["https://tool.example/cb"],
    } as never);
    for (const userId of ["alex", "colleague"]) {
      await server.db.insert(schema.oauthRefreshToken).values({
        id: `refresh-${userId}`,
        token: `token-${userId}`,
        clientId: "alex-tool",
        userId,
        scopes: ["checkstack:read"],
        expiresAt: later,
        createdAt: now,
      } as never);
    }

    const token = await requestReset({ server, id: "alex" });
    expect((await reset({ server, token: token! })).status).toBe(200);

    expect(await server.whoIs(cookie)).toBeUndefined();
    const refresh = await server.db.select().from(schema.oauthRefreshToken);
    expect(refresh.map((row) => row.userId)).toEqual(["colleague"]);
    const [pat] = await server.db.select().from(schema.personalAccessToken);
    expect(pat?.revokedAt).not.toBeNull();
    const [client] = await server.db.select().from(schema.oauthClient);
    expect(client?.disabled ?? false).toBe(false);
    await server.signIn({ id: "alex", password: NEW_PASSWORD });
  });

  it("a password change that signs out other sessions does so at once", async () => {
    await server.addUser({ id: "bea" });
    const mine = await server.signIn({ id: "bea" });
    const other = await server.signIn({ id: "bea" });
    const response = await server.request({
      path: "/change-password",
      cookie: mine,
      body: { currentPassword: PASSWORD, newPassword: NEW_PASSWORD, revokeOtherSessions: true },
    });
    expect(response.status).toBe(200);
    expect(await server.whoIs(other)).toBeUndefined();
  });

  it("only the browser's own session request extends a session, together with its cookie", async () => {
    await server.addUser({ id: "ida" });
    // Without the cached copy: every read goes to the database.
    const cookie = (await server.signIn({ id: "ida" }))
      .split("; ")
      .filter((part) => !part.includes("session_data"))
      .join("; ");
    const expiry = async () => {
      const [row] = await server.db
        .select({ expiresAt: schema.session.expiresAt })
        .from(schema.session)
        .where(eq(schema.session.userId, "ida"));
      return row!.expiresAt.getTime();
    };
    // Two days old, so a renewal is due.
    const due = new Date(Date.now() + 5 * 86_400_000);
    await server.db.update(schema.session).set({ expiresAt: due }).where(eq(schema.session.userId, "ida"));

    // What an API call and the check of an open signal socket run.
    expect(await server.whoIs(cookie)).toMatchObject({ id: "ida" });
    expect(await expiry()).toBe(due.getTime());

    const response = await server.request({ path: "/get-session", cookie });
    expect(response.headers.getSetCookie().some((entry) => entry.includes("session_token="))).toBe(true);
    expect(await expiry()).toBeGreaterThan(due.getTime());
  });

  it("signing out ends every copy of the session", async () => {
    await server.addUser({ id: "cleo" });
    const cookie = await server.signIn({ id: "cleo" });
    await server.request({ path: "/sign-out", cookie, body: {} });
    expect(await server.whoIs(cookie)).toBeUndefined();
  });

  it("a reset message that cannot be sent is logged, and the answer stays the same", async () => {
    await server.addUser({ id: "dan" });
    server.delivery.fail = true;
    const unhandled: unknown[] = [];
    const onUnhandled = (error: unknown) => unhandled.push(error);
    process.on("unhandledRejection", onUnhandled);
    try {
      expect(await requestReset({ server, id: "dan" })).toBeUndefined();
      expect(unhandled).toEqual([]);
      expect(JSON.stringify(server.logger.error.mock.calls)).toContain("no channel works");
    } finally {
      process.off("unhandledRejection", onUnhandled);
      server.delivery.fail = false;
    }
  });

  it("somebody who signs in through a provider gets no password unless it is allowed", async () => {
    await server.addUser({ id: "eve", provider: "ldap" });
    await allowPasswords(false);
    expect(await requestReset({ server, id: "eve" })).toBeUndefined();

    // A link sent while it was allowed does not work once it is not.
    await allowPasswords(true);
    const token = await requestReset({ server, id: "eve" });
    await allowPasswords(false);
    expect((await reset({ server, token: token! })).status).toBe(403);
    expect(await accountsOf("eve")).toEqual(["ldap"]);

    await allowPasswords(true);
    const allowed = await requestReset({ server, id: "eve" });
    expect((await reset({ server, token: allowed! })).status).toBe(200);
    expect(await accountsOf("eve")).toEqual(["credential", "ldap"]);
    const audit = await server.db
      .select({ action: schema.identityAuditEvent.action, target: schema.identityAuditEvent.targetUserId })
      .from(schema.identityAuditEvent);
    expect(audit).toEqual([{ action: "password-added", target: "eve" }]);
  });

  describe("the client address", () => {
    const addressOf = async (headers: Record<string, string>) => {
      await server.db.delete(schema.session);
      await server.signIn({ id: "bea", password: NEW_PASSWORD, headers });
      const [row] = await server.db.select().from(schema.session);
      return row?.ipAddress;
    };
    it("is the connection's when no header names one, and one of several entries otherwise", async () => {
      expect(await addressOf({})).toBe("198.51.100.7");
      expect(await addressOf({ "x-forwarded-for": "203.0.113.5, 10.0.0.2" })).toBe("203.0.113.5");
      // Never the header itself when a client sends it.
      expect(await addressOf({ "x-checkstack-client-ip": "192.0.2.1" })).toBe("198.51.100.7");
    });
  });
});

describe.skipIf(!isIntegrationEnabled())("AI tools on a plain http address", () => {
  let server: Server;
  beforeAll(async () => {
    server = await startAuthServer({ baseUrl: "http://192.168.1.123:3000" });
  });
  afterAll(async () => {
    await server?.stop();
  });

  it("cannot be turned on, and a stored 'on' does not keep the backend from starting", async () => {
    const registration = server
      .plugin()
      .settings.find((entry) => entry.definition.id === mcpOAuthSettings.id);
    const { beforeChange } = registration?.options as {
      beforeChange: (args: unknown) => unknown;
    };
    expect(() => beforeChange({ patch: { enabled: true } })).toThrow(/BASE_URL is http:\/\/192\.168\.1\.123:3000/);
    expect(() => beforeChange({ patch: { enabled: false } })).not.toThrow();

    await server.settings.update({ def: mcpOAuthSettings, patch: { enabled: true } });
    await server.restart();
    expect(JSON.stringify(server.logger.error.mock.calls)).toContain("AI tools cannot connect");
    await server.addUser({ id: "finn" });
    await server.signIn({ id: "finn" });
  });
});

describe.skipIf(!isIntegrationEnabled())("connecting an AI tool", () => {
  const REDIRECT = "http://127.0.0.1:9123/callback";
  let server: Server;
  let cookie: string;
  beforeAll(async () => {
    server = await startAuthServer();
    await server.settings.update({
      def: mcpOAuthSettings,
      patch: { enabled: true, allowDynamicClientRegistration: true },
    });
    await server.restart();
    await server.addUser({ id: "gail" });
    cookie = await server.signIn({ id: "gail" });
  });
  afterAll(async () => {
    await server?.stop();
  });

  /** Register an app and open its request, up to the signed consent page. */
  const askFor = async (scope: string) => {
    const registered = await server.request({
      path: "/oauth2/register",
      body: {
        client_name: "Tool",
        redirect_uris: [REDIRECT],
        token_endpoint_auth_method: "none",
        scope,
      },
    });
    const { client_id } = z.object({ client_id: z.string() }).parse(await registered.json());
    const query = new URLSearchParams({
      response_type: "code",
      client_id,
      redirect_uri: REDIRECT,
      scope,
      state: "s",
      code_challenge: "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
      code_challenge_method: "S256",
    });
    const response = await server.request({ path: `/oauth2/authorize?${query}`, cookie });
    const location = response.headers.get("location");
    if (!location) throw new Error(`authorize: ${response.status} ${await response.text()}`);
    return { clientId: client_id, oauth_query: new URL(location, "https://checkstack.example").search.slice(1) };
  };

  it("an approval grants exactly what it names, and has to name something", async () => {
    const { clientId, oauth_query } = await askFor(
      "checkstack:read checkstack:write:none demo.thing.manage",
    );
    const decide = (body: Record<string, unknown>) =>
      server.request({ path: "/oauth2/consent", cookie, body: { accept: true, oauth_query, ...body } });
    const stored = () =>
      server.db
        .select({ scopes: schema.oauthConsent.scopes })
        .from(schema.oauthConsent)
        .where(eq(schema.oauthConsent.clientId, clientId));

    for (const body of [
      {},
      { scope: "" },
      { scope: "checkstack:read demo.thing.manage" },
      { scope: "checkstack:read checkstack:write:none demo.thing.manage" },
    ]) {
      expect((await decide(body)).status).toBe(400);
    }
    expect(await stored()).toEqual([]);

    expect((await decide({ scope: "checkstack:read checkstack:write:none" })).status).toBeLessThan(400);
    expect(await stored()).toEqual([{ scopes: ["checkstack:read", "checkstack:write:none"] }]);
  });

  it("an app that names its rules gets those and the level that was chosen", async () => {
    const { clientId, oauth_query } = await askFor(
      "checkstack:read checkstack:level:safe checkstack:level:all demo.thing.manage",
    );
    const decide = (scope: string) =>
      server.request({ path: "/oauth2/consent", cookie, body: { accept: true, oauth_query, scope } });
    expect((await decide("checkstack:level:safe checkstack:level:all demo.thing.manage")).status).toBe(400);
    expect((await decide("checkstack:read checkstack:level:safe demo.thing.manage")).status).toBeLessThan(400);
    expect(
      await server.db
        .select({ scopes: schema.oauthConsent.scopes })
        .from(schema.oauthConsent)
        .where(eq(schema.oauthConsent.clientId, clientId)),
    ).toEqual([{ scopes: ["checkstack:read", "checkstack:level:safe", "demo.thing.manage"] }]);
  });

  it("a signed-in user cannot add or change apps past the administrator's setting", async () => {
    for (const path of [
      "/oauth2/create-client",
      "/oauth2/update-client",
      "/oauth2/delete-client",
      "/oauth2/client/rotate-secret",
      "/oauth2/update-consent",
      "/admin/oauth2/create-client",
      "/admin/oauth2/update-client",
    ]) {
      const response = await server.request({ path, cookie, body: { redirect_uris: [REDIRECT] } });
      expect({ path, status: response.status }).toEqual({ path, status: 404 });
    }
    // The name the consent page shows still loads.
    const { clientId } = await askFor("checkstack:read");
    const name = await server.request({ path: `/oauth2/public-client?client_id=${clientId}`, cookie });
    expect(name.status).toBe(200);
  });
});
