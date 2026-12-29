import { type NotificationStrategyRegistry, type RegisteredNotificationStrategy } from "@checkstack/notification-backend-api";
import { afterEach, beforeEach, describe, expect, it, mock } from "bun:test";
import { signOAuthState, type ConfigService } from "@checkstack/backend-api";
import { createMockLogger } from "@checkstack/test-utils-backend";
import {
  createOAuthCallbackHandler,
  NOTIFICATION_OAUTH_DEFAULT_RETURN_URL,
  notificationOAuthStatePurpose,
} from "./oauth-callback-handler";

const SECRET = "notification-oauth-test-secret-0123456789";
const STRATEGY = "test-plugin.slack";
const BASE = "https://app.example";

function makeConfigService() {
  const writes: Array<{ id: string; data: unknown }> = [];
  const service = {
    set: mock(async ({ id, data }: { id: string; data: unknown }) => {
      writes.push({ id, data });
    }),
    get: mock(async () => ({ clientId: "cid" })),
    getRedacted: mock(async () => undefined),
    delete: mock(async () => {}),
    list: mock(async () => []),
  } as unknown as ConfigService;
  return { service, writes };
}

function makeRegistry({ externalId }: { externalId: string }): NotificationStrategyRegistry {
  const strategy = {
    id: "slack",
    qualifiedId: STRATEGY,
    ownerPluginId: "test-plugin",
    config: { schema: {}, version: 1 },
    oauth: {
      client: () => ({ clientId: "cid", clientSecret: "cs" }),
      endpoints: () => ({
        tokenUrl: "https://provider.example/token",
        authorizationUrl: "https://provider.example/authorize",
      }),
      scopes: ["x"],
      parseTokenResponse: () => ({ externalId }),
    },
  } as unknown as RegisteredNotificationStrategy;
  return {
    forPlugin: () => ({ register: mock(() => {}) }),
    getStrategy: ({ qualifiedId: id }: { qualifiedId: string }) => (id === STRATEGY ? strategy : undefined),
    getStrategies: () => [strategy],
    getStrategiesForUser: () => [strategy],
  } as unknown as NotificationStrategyRegistry;
}

function callbackRequest(state: string): Request {
  return new Request(
    `${BASE}/api/notification/oauth/${STRATEGY}/callback?code=abc&state=${encodeURIComponent(state)}`,
  );
}

function stateFor({
  userId,
  returnUrl = "/settings/notifications",
  strategyId = STRATEGY,
}: {
  userId: string;
  returnUrl?: string;
  strategyId?: string;
}): string {
  return signOAuthState({
    userId,
    returnUrl,
    purpose: notificationOAuthStatePurpose(strategyId),
    defaultReturnUrl: "/settings/notifications",
  });
}

describe("NOTIFICATION_OAUTH_DEFAULT_RETURN_URL", () => {
  it("lands on the mounted notification settings page", () => {
    expect(NOTIFICATION_OAUTH_DEFAULT_RETURN_URL).toBe("/settings/notifications");
  });
});

describe("notification OAuth callback", () => {
  const originalSecret = process.env.BETTER_AUTH_SECRET;
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    process.env.BETTER_AUTH_SECRET = SECRET;
    globalThis.fetch = mock(async () =>
      Response.json({ access_token: "at-1", refresh_token: "rt-1" }),
    ) as unknown as typeof fetch;
  });
  afterEach(() => {
    process.env.BETTER_AUTH_SECRET = originalSecret;
    globalThis.fetch = originalFetch;
  });

  function build(sessionUserId?: string, externalId = "ext-1") {
    const config = makeConfigService();
    const handler = createOAuthCallbackHandler({
      db: {} as never,
      configService: config.service,
      strategyRegistry: makeRegistry({ externalId }),
      baseUrl: BASE,
      logger: createMockLogger(),
      getRequestUserId: async () => sessionUserId,
    });
    return { handler, writes: config.writes };
  }

  it("links the account of the user the signed state was minted for", async () => {
    const { handler, writes } = build("u1");
    const res = await handler(callbackRequest(stateFor({ userId: "u1" })));
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe(
      `${BASE}/settings/notifications?linked=${STRATEGY}`,
    );
    expect(writes.some((w) => w.id.includes("u1"))).toBe(true);
  });

  it("links nothing when the provider does not say who signed in", async () => {
    const { handler, writes } = build("u1", " ");
    const res = await handler(callbackRequest(stateFor({ userId: "u1" })));
    expect(res.headers.get("location")).toContain("?error=");
    expect(writes).toHaveLength(0);
  });

  it("works without a session cookie (signed state alone)", async () => {
    const { handler, writes } = build(undefined);
    await handler(callbackRequest(stateFor({ userId: "u1" })));
    expect(writes.some((w) => w.id.includes("u1"))).toBe(true);
  });

  it("rejects the legacy unsigned state (no token storage for a forged userId)", async () => {
    const { handler, writes } = build(undefined);
    const forged = btoa(JSON.stringify({ userId: "victim", returnUrl: "/" }));
    const res = await handler(callbackRequest(forged));
    expect(res.headers.get("location")).toContain("error=");
    expect(writes).toHaveLength(0);
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });

  it("rejects a state minted for another strategy", async () => {
    const { handler, writes } = build("u1");
    const res = await handler(
      callbackRequest(stateFor({ userId: "u1", strategyId: "other.strategy" })),
    );
    expect(res.headers.get("location")).toContain("error=");
    expect(writes).toHaveLength(0);
  });

  it("rejects when the signed-in session belongs to a different user", async () => {
    const { handler, writes } = build("attacker");
    const res = await handler(callbackRequest(stateFor({ userId: "victim" })));
    expect(res.headers.get("location")).toContain("error=");
    expect(writes).toHaveLength(0);
  });

  it("never redirects off-site, even with a hostile returnUrl", async () => {
    const { handler } = build("u1");
    const res = await handler(
      callbackRequest(stateFor({ userId: "u1", returnUrl: "//evil.example/x" })),
    );
    expect(res.headers.get("location")).toBe(
      `${BASE}/settings/notifications?linked=${STRATEGY}`,
    );
  });
});
