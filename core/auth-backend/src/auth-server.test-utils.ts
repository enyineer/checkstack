import path from "node:path";
import { fileURLToPath } from "node:url";
import { hashPassword } from "better-auth/crypto";
import { coreServices, PEER_IP_HEADER } from "@checkstack/backend-api";
import { isPasswordAccountProvider } from "@checkstack/auth-common";
import { NotificationApi } from "@checkstack/notification-common";
import {
  createFakeCacheManager,
  createMemoryConfig,
  createMockLogger,
  createTestPlugin,
  mockApi,
  provideService,
  withTestDb,
  type TestDb,
} from "@checkstack/test-utils-backend";
import { createSettingsService, hostServices } from "@checkstack/backend-api/host";
import { definePluginMetadata } from "@checkstack/common";
import { authStrategyExtensionPoint } from "@checkstack/auth-backend-api";
import { fixturePasswordStrategy, fixtureStrategy } from "./test-strategies";
import type { createAuthRouter } from "./router";
import { createAuthCache } from "./auth-cache";
import authPlugin from "./index";
import * as schema from "./schema";

const BASE = "https://checkstack.example";
export const PASSWORD = "correct horse battery";

/**
 * The REAL auth plugin (its own `init`, better-auth, hooks and HTTP handler)
 * over a real Postgres, for the integration tests of what only the wiring
 * decides. `boot()` runs `init` again on the same stored state: a restart.
 */
export async function startAuthServer({
  baseUrl = BASE,
  accessRules = [
    { id: "demo.thing.manage", description: "Manage things" },
    { id: "demo.thing.read", description: "See things" },
  ],
}: {
  baseUrl?: string;
  /** The rules plugins have registered; a test may add to it later. */
  accessRules?: Array<{ id: string; description: string }>;
} = {}) {
  const testDb: TestDb<typeof schema> = await withTestDb({
    schema,
    migrationsFolder: path.resolve(
      path.dirname(fileURLToPath(import.meta.url)),
      "..",
      "drizzle",
    ),
  });
  const env = { BASE_URL: process.env.BASE_URL, BETTER_AUTH_SECRET: process.env.BETTER_AUTH_SECRET };
  process.env.BASE_URL = baseUrl;
  process.env.BETTER_AUTH_SECRET = "it-secret-it-secret-it-secret-it-secret";

  const config = createMemoryConfig();
  const settings = createSettingsService({ config });
  const cacheManager = createFakeCacheManager();
  const logger = createMockLogger();
  const messages: Array<{ userId: string; url: string }> = [];
  const delivery = { fail: false };

  const boot = async () => {
    let handler: ((req: Request) => Promise<Response>) | undefined;
    let router: ReturnType<typeof createAuthRouter> | undefined;
    const plugin = createTestPlugin({
      plugin: authPlugin,
      database: testDb.db,
      apis: [
        mockApi(NotificationApi, {
          sendTransactional: async ({
            userId,
            notification,
          }: {
            userId: string;
            notification: { action?: { url: string } };
          }) => {
            if (delivery.fail) throw new Error("no channel works");
            messages.push({ userId, url: notification.action?.url ?? "" });
            return { deliveredCount: 1, results: [] };
          },
        } as never),
      ],
      services: [
        provideService(coreServices.config, config),
        provideService(coreServices.settings, settings),
        provideService(coreServices.cacheManager, cacheManager as never),
        provideService(coreServices.logger, logger as never),
        provideService(hostServices.pluginIntrospection, {
          getAllAccessRules: () => accessRules,
          // Nothing known: every resource type is accepted.
          getResourceKinds: () => null,
          getRenamedPlugins: () => [],
          getAnonymousUsableAccessRuleIds: () => [],
        } as never),
        provideService(coreServices.rpc, {
          registerRouter: (args: { router: typeof router }) => {
            router = args.router;
          },
          registerHttpHandler: (args: { handler: typeof handler }) => {
            handler = args.handler;
          },
          registerWellKnownHandler: () => {},
        } as never),
      ],
      unprovidedServices: "record",
    });
    plugin
      .extensionPointHandle({
        ref: authStrategyExtensionPoint,
        contributor: {
          ...definePluginMetadata({ pluginId: "auth-credential", title: "Password" }),
          firstParty: true,
        },
      })
      .register(fixturePasswordStrategy() as never);
    plugin
      .extensionPointHandle({
        ref: authStrategyExtensionPoint,
        contributor: {
          ...definePluginMetadata({ pluginId: "auth-ldap", title: "LDAP" }),
          firstParty: true,
        },
      })
      .register(fixtureStrategy({ id: "ldap" }) as never);
    await plugin.init();
    return { plugin, handler: handler!, router: router! };
  };
  let running = await boot();

  const request = async ({
    path,
    body,
    cookie,
    headers = {},
  }: {
    path: string;
    body?: unknown;
    cookie?: string;
    headers?: Record<string, string>;
  }) =>
    running.handler(
      new Request(`${baseUrl}/api/auth${path}`, {
        method: body === undefined ? "GET" : "POST",
        headers: {
          origin: baseUrl,
          [PEER_IP_HEADER]: "198.51.100.7",
          ...(body === undefined ? {} : { "content-type": "application/json" }),
          ...(cookie ? { cookie } : {}),
          ...headers,
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      }),
    );

  const principalOf = async (headers: Record<string, string>) => {
    const service = running.plugin.providedServices.find(
      (provided) => "authenticate" in (provided.impl as object) || "validate" in (provided.impl as object),
    )!.impl as { authenticate?: (r: Request) => Promise<unknown>; validate?: (r: Request) => Promise<unknown> };
    const req = new Request(`${baseUrl}/api/catalog/x`, { headers });
    return (await (service.validate ?? service.authenticate)!(req)) as
      | { id: string }
      | undefined;
  };

  /** An OAuth token request, which is form encoded. */
  const formRequest = async ({
    path,
    fields,
    headers = {},
  }: {
    path: string;
    fields: Record<string, string>;
    headers?: Record<string, string>;
  }) =>
    running.handler(
      new Request(`${baseUrl}/api/auth${path}`, {
        method: "POST",
        headers: {
          origin: baseUrl,
          [PEER_IP_HEADER]: "198.51.100.7",
          "content-type": "application/x-www-form-urlencoded",
          ...headers,
        },
        body: new URLSearchParams(fields).toString(),
      }),
    );

  return {
    db: testDb.db,
    formRequest,
    settings,
    logger,
    messages,
    delivery,
    authCache: createAuthCache({ cacheManager: cacheManager as never, logger: logger as never }),
    request,
    plugin: () => running.plugin,
    router: () => running.router,
    restart: async () => {
      await running.plugin.cleanup();
      running = await boot();
    },
    /** A user, with a password unless they sign in through a provider. */
    addUser: async ({ id, provider = "credential" }: { id: string; provider?: string }) => {
      const now = new Date();
      await testDb.db.insert(schema.user).values({
        id,
        email: `${id}@example.com`,
        name: id,
        emailVerified: true,
        createdAt: now,
        updatedAt: now,
      });
      await testDb.db.insert(schema.account).values({
        id: crypto.randomUUID(),
        accountId: id,
        providerId: provider,
        userId: id,
        password: isPasswordAccountProvider({ providerId: provider }) ? await hashPassword(PASSWORD) : undefined,
        createdAt: now,
        updatedAt: now,
      });
    },
    /** Sign in with a password and return the browser's cookies. */
    signIn: async ({ id, password = PASSWORD, headers }: { id: string; password?: string; headers?: Record<string, string> }) => {
      const response = await request({
        path: "/sign-in/email",
        body: { email: `${id}@example.com`, password },
        headers,
      });
      if (!response.ok) throw new Error(`sign-in: ${response.status} ${await response.text()}`);
      return response.headers
        .getSetCookie()
        .map((cookie) => cookie.split(";")[0])
        .join("; ");
    },
    /** Who the platform thinks a browser is: the real `authenticate`. */
    whoIs: (cookie: string) => principalOf({ cookie }),
    /** The same for any credential a request can carry. */
    principalOf,
    stop: async () => {
      await running.plugin.cleanup();
      for (const [key, value] of Object.entries(env)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
      await testDb.dispose();
    },
  };
}
