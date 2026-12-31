/**
 * Router tests for "Send me a code" (account linking case (d)): the browser
 * flow is keyed ONLY by the HttpOnly link-flow cookie, a correct code signs
 * the browser in by setting the session cookies on the RPC response, and
 * "This wasn't me" is only for the account the request targets.
 */
import { fixtureRegistry } from "./test-strategies";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { call } from "@orpc/server";
import type { AuthUser, SafeDatabase } from "@checkstack/backend-api";
import { createMockRpcContext } from "@checkstack/test-utils-backend";
import { LINK_FLOW_COOKIE, pluginMetadata } from "@checkstack/auth-common";
import { createAuthRouter } from "./router";
import type { LinkByCodeService } from "./link-by-code";
import type * as schema from "./schema";

const TOKEN = "flow-token-flow-token-flow-token-0123";
const owner: AuthUser = { type: "user", id: "owner", accessRules: [], roles: [] };
const stranger: AuthUser = { type: "user", id: "stranger", accessRules: [], roles: [] };

function createFakeLinkByCode() {
  const calls: Array<{ method: string; args: unknown }> = [];
  let confirmResult: Awaited<ReturnType<LinkByCodeService["confirm"]>> = {
    ok: true,
    userId: "owner",
  };
  let denied = false;
  const service: LinkByCodeService = {
    getPending: async (args) => {
      calls.push({ method: "getPending", args });
      if (args.token === TOKEN && denied) return { status: "none", denied: true };
      return args.token === TOKEN
        ? {
            status: "pending",
            providerName: "SAML SSO",
            assertedIdentity: '"jdoe"',
            channels: [{ id: "email:smtp", kind: "email", label: "Email to j•••@acme.com" }],
            codeSent: null,
          }
        : { status: "none" };
    },
    sendCode: async (args) => {
      calls.push({ method: "sendCode", args });
      return args.token === TOKEN
        ? { ok: true, expiresAt: new Date(0) }
        : { ok: false, reason: "no-pending-link" };
    },
    confirm: async (args) => {
      calls.push({ method: "confirm", args });
      return args.token === TOKEN ? confirmResult : { ok: false, reason: "no-pending-link" };
    },
    getMyRequest: async ({ userId, requestId }) =>
      userId === "owner" && requestId === "req-1"
        ? {
            id: "req-1",
            providerName: "SAML SSO",
            assertedIdentity: '"jdoe"',
            status: "pending",
            createdAt: new Date(0),
            expired: false,
          }
        : undefined,
    reportNotMe: async ({ userId, requestId }) => {
      if (userId !== "owner" || requestId !== "req-1") return "not-found";
      denied = true;
      return "denied";
    },
  };
  return {
    service,
    calls,
    setConfirm: (r: typeof confirmResult) => {
      confirmResult = r;
    },
  };
}

describe("link by code router", () => {
  const env = { base: process.env.BASE_URL, secret: process.env.BETTER_AUTH_SECRET };
  beforeAll(() => {
    process.env.BASE_URL = "https://cs.example";
    process.env.BETTER_AUTH_SECRET = "test-secret";
  });
  afterAll(() => {
    process.env.BASE_URL = env.base;
    process.env.BETTER_AUTH_SECRET = env.secret;
  });

  let fake = createFakeLinkByCode();
  const bridgeRequests: Request[] = [];
  const build = () =>
    createAuthRouter(
      {} as unknown as SafeDatabase<typeof schema>,
      fixtureRegistry({ strategies: [] }),
      async () => {},
      {} as never,
      { getAccessRules: () => [] },
      () => ({
        handler: async (req: Request) => {
          bridgeRequests.push(req);
          const headers = new Headers({ "content-type": "application/json" });
          headers.append("set-cookie", "better-auth.session_token=s1; Path=/; HttpOnly");
          headers.append("set-cookie", "better-auth.session_data=d1; Path=/; HttpOnly");
          return new Response(JSON.stringify({ sessionId: "s1" }), { headers });
        },
      }),
      undefined,
      undefined,
      undefined,
      { linkByCode: fake.service },
    );

  beforeEach(() => {
    fake = createFakeLinkByCode();
    bridgeRequests.length = 0;
  });

  const browser = ({
    withCookie,
    user,
    responseHeaders,
    noResponseHeaders = false,
  }: {
    withCookie: boolean;
    user?: AuthUser;
    responseHeaders?: Headers;
    /** A transport that cannot set cookies (e.g. a service call). */
    noResponseHeaders?: boolean;
  }) => {
    const requestHeaders = new Headers({ "user-agent": "test-browser" });
    if (withCookie) requestHeaders.set("cookie", `other=1; ${LINK_FLOW_COOKIE}=${TOKEN}`);
    return {
      context: createMockRpcContext({
        user,
        pluginMetadata,
        requestHeaders,
        responseHeaders: noResponseHeaders
          ? undefined
          : (responseHeaders ?? new Headers()),
      }),
    };
  };

  it("reads the pending sign-in from the cookie, never from the input", async () => {
    const router = build();
    expect(await call(router.getPendingLinkByCode, undefined, browser({ withCookie: false }))).toEqual({
      status: "none",
    });
    const pending = await call(router.getPendingLinkByCode, undefined, browser({ withCookie: true }));
    expect(pending.status).toBe("pending");
    expect(fake.calls.map((c) => c.args)).toEqual([{ token: undefined }, { token: TOKEN }]);
  });

  it("sends a code only for the browser that holds the flow", async () => {
    const router = build();
    expect(
      await call(router.sendLinkCode, { channelId: "email:smtp" }, browser({ withCookie: false })),
    ).toEqual({ ok: false, reason: "no-pending-link" });
    expect(
      (await call(router.sendLinkCode, { channelId: "email:smtp" }, browser({ withCookie: true }))).ok,
    ).toBe(true);
  });

  it("a correct code signs the browser in and clears the flow cookie", async () => {
    const router = build();
    const responseHeaders = new Headers();
    const result = await call(
      router.confirmLinkCode,
      { code: "123456" },
      browser({ withCookie: true, responseHeaders }),
    );
    expect(result).toEqual({ ok: true });
    // The session is minted for the account the code proved, nobody else.
    const body = (await bridgeRequests[0].json()) as { userId: string };
    expect(body.userId).toBe("owner");
    const cookies = responseHeaders.getSetCookie();
    expect(cookies).toContain("better-auth.session_token=s1; Path=/; HttpOnly");
    expect(cookies).toContain("better-auth.session_data=d1; Path=/; HttpOnly");
    expect(cookies.some((c) => c.startsWith(`${LINK_FLOW_COOKIE}=;`) && c.includes("Max-Age=0"))).toBe(
      true,
    );
  });

  it("a wrong code signs nobody in", async () => {
    fake.setConfirm({ ok: false, reason: "wrong", attemptsLeft: 4 });
    const router = build();
    const responseHeaders = new Headers();
    expect(
      await call(router.confirmLinkCode, { code: "000000" }, browser({ withCookie: true, responseHeaders })),
    ).toEqual({ ok: false, reason: "wrong", attemptsLeft: 4 });
    expect(bridgeRequests).toHaveLength(0);
    expect(responseHeaders.getSetCookie()).toEqual([]);
  });

  it("refuses before spending the code when the transport cannot set cookies", async () => {
    const router = build();
    await expect(
      call(router.confirmLinkCode, { code: "123456" }, browser({ withCookie: true, noResponseHeaders: true })),
    ).rejects.toThrow("needs a browser request");
    expect(fake.calls.filter((c) => c.method === "confirm")).toHaveLength(0);
  });

  describe("This wasn't me", () => {
    it("the targeted account sees and reports its request", async () => {
      const router = build();
      const request = await call(router.getMyLinkRequest, { requestId: "req-1" }, browser({ withCookie: false, user: owner }));
      expect(request.id).toBe("req-1");
      expect(
        await call(router.reportLinkRequestNotMe, { requestId: "req-1" }, browser({ withCookie: false, user: owner })),
      ).toEqual({ outcome: "denied" });
    });

    it("the waiting browser reads the denial through the same status read", async () => {
      const router = build();
      expect(
        (await call(router.getPendingLinkByCode, undefined, browser({ withCookie: true }))).status,
      ).toBe("pending");
      await call(router.reportLinkRequestNotMe, { requestId: "req-1" }, browser({ withCookie: false, user: owner }));
      expect(await call(router.getPendingLinkByCode, undefined, browser({ withCookie: true }))).toEqual({
        status: "none",
        denied: true,
      });
      // Another browser (no flow cookie) learns nothing about the request.
      expect(await call(router.getPendingLinkByCode, undefined, browser({ withCookie: false }))).toEqual({
        status: "none",
      });
    });

    it("WRONG USER: another account gets NOT_FOUND for both", async () => {
      const router = build();
      await expect(
        call(router.getMyLinkRequest, { requestId: "req-1" }, browser({ withCookie: false, user: stranger })),
      ).rejects.toThrow("Not found");
      await expect(
        call(router.reportLinkRequestNotMe, { requestId: "req-1" }, browser({ withCookie: false, user: stranger })),
      ).rejects.toThrow("Not found");
    });
  });
});
