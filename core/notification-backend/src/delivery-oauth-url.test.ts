import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { call } from "@orpc/server";
import { testPluginMetadata } from "@checkstack/common";
import { createMockLogger, createMockRpcContext } from "@checkstack/test-utils-backend";
import { createNotificationRouter } from "./router";

const STRATEGY = "notification-teams.teams";

const strategy = {
  qualifiedId: STRATEGY,
  config: { version: 1, schema: { safeParse: (data: unknown) => ({ success: true, data }) } },
  oauth: {
    client: () => ({ clientId: "cid", clientSecret: "cs" }),
    endpoints: () => ({
      tokenUrl: "https://provider.example/token",
      authorizationUrl: "https://provider.example/authorize",
    }),
    scopes: ["openid"],
  },
};

describe("getDeliveryOAuthUrl", () => {
  const before = { base: process.env.BASE_URL, secret: process.env.BETTER_AUTH_SECRET };
  beforeEach(() => {
    process.env.BETTER_AUTH_SECRET = "delivery-oauth-test-secret-0123456789";
  });
  afterEach(() => {
    if (before.base === undefined) delete process.env.BASE_URL;
    else process.env.BASE_URL = before.base;
    if (before.secret === undefined) delete process.env.BETTER_AUTH_SECRET;
    else process.env.BETTER_AUTH_SECRET = before.secret;
  });

  // The setup guide shows this address and the callback repeats it when it
  // exchanges the code: a provider refuses the sign-in unless all three match.
  it("sends the registered redirect URI, also when BASE_URL ends with a slash", async () => {
    const router = createNotificationRouter({
      database: {} as never,
      verification: {} as never,
      configService: { get: async () => ({ tenantId: "t" }) } as never,
      signalService: {} as never,
      strategyRegistry: { getStrategies: () => [strategy], getStrategy: () => strategy } as never,
      rpcApi: { forPlugin: () => ({}) } as never,
      logger: createMockLogger(),
      cache: {} as never,
    });
    for (const base of ["https://checkstack.example.com", "https://checkstack.example.com/"]) {
      process.env.BASE_URL = base;
      const { authUrl } = await call(
        router.getDeliveryOAuthUrl,
        { strategyId: STRATEGY },
        {
          context: createMockRpcContext({
            pluginMetadata: testPluginMetadata({ pluginId: "notification" }),
            user: { type: "user", id: "ada", accessRules: [] },
          }),
        },
      );
      expect(new URL(authUrl).searchParams.get("redirect_uri")).toBe(
        `https://checkstack.example.com/api/notification/oauth/${STRATEGY}/callback`,
      );
    }
  });
});
