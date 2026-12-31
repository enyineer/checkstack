import { describe, expect, it, mock } from "bun:test";
import { call } from "@orpc/server";
import { z } from "zod";
import { Versioned } from "@checkstack/common";
import { createMockRpcContext } from "@checkstack/test-utils-backend";
import { createAuthRouter } from "./router";
import {
  fixturePasswordStrategy,
  fixtureRegistry,
  fixtureStrategy,
} from "./test-strategies";

/**
 * The strategy surface of the auth router: what the login page and the admin
 * pages are told, how enabled state and ownership are decided. Nothing here
 * depends on a strategy's id; every behavior is a declared one.
 */

const admin = {
  type: "user" as const,
  id: "admin",
  accessRules: ["*"],
  roles: ["admin"],
} as never;

const chain = (data: unknown[] = []) => {
  const c: Record<string, unknown> = {
    where: () => c,
    limit: () => c,
    groupBy: () => c,
    innerJoin: () => c,
    orderBy: () => c,
    then: (resolve: (value: unknown) => unknown) =>
      Promise.resolve(resolve(data)),
  };
  return c;
};

const db = (): never =>
  ({
    select: mock(() => ({ from: mock(() => chain([])) })),
    insert: mock(() => ({ values: mock(() => chain()) })),
    transaction: mock(async (fn: (tx: unknown) => unknown) => fn({})),
  }) as never;

const configStoring = (stored: Record<string, unknown>) =>
  ({
    get: mock(async ({ id }: { id: string }) => stored[id]),
    getRedacted: mock(async () => ({})),
    set: mock(async () => {}),
    delete: mock(async () => {}),
    list: mock(async () => []),
  }) as never;

const makeRouter = ({
  registry,
  stored = {},
  reload = async () => {},
}: {
  registry: ReturnType<typeof fixtureRegistry>;
  stored?: Record<string, unknown>;
  reload?: () => Promise<void>;
}) =>
  createAuthRouter(
    db(),
    registry,
    reload,
    configStoring(stored),
    { getAccessRules: () => [] },
    () => undefined,
  );

describe("getEnabledStrategies", () => {
  const registry = fixtureRegistry({
    strategies: [
      fixtureStrategy({ id: "z-last", label: "Zed", order: 50 }),
      fixtureStrategy({
        id: "acme.sso",
        kind: "oauth",
        label: "Acme SSO",
        order: 10,
        oauth: { protocol: "generic", describe: () => ({ clientId: "x" }) },
        clientFlow: undefined,
      }),
      fixtureStrategy({
        id: "acme.pw",
        kind: "local-credential",
        label: "Passwords",
        order: 0,
        defaultEnabled: true,
        requiresManualRegistration: true,
        clientFlow: undefined,
      }),
      fixtureStrategy({ id: "off", label: "Off" }),
    ],
  });

  it("serves the declared kind, flow and flags, in picker order, without a stored choice", async () => {
    const router = makeRouter({
      registry,
      stored: {
        "z-last.meta": { enabled: true },
        "acme.sso.meta": { enabled: true },
      },
    });
    const result = await call(router.getEnabledStrategies, undefined, {
      context: createMockRpcContext({ user: undefined }),
    });
    // `off` has no stored choice and no declared default: not offered.
    expect(result.map((s) => s.id)).toEqual(["acme.pw", "acme.sso", "z-last"]);
    const [password, oauth, external] = result;
    expect(password).toMatchObject({
      kind: "local-credential",
      requiresManualRegistration: true,
      supportsConnect: false,
    });
    expect(password?.clientFlow).toBeUndefined();
    expect(oauth).toMatchObject({
      kind: "oauth",
      label: "Acme SSO",
      clientFlow: { type: "oauth" },
      supportsConnect: true,
    });
    expect(external).toMatchObject({
      kind: "external",
      clientFlow: { type: "redirect", target: "/login/z-last" },
      supportsConnect: false,
    });
  });

  it("honors the admin turning the declared-default method off", async () => {
    const router = makeRouter({
      registry,
      stored: { "acme.pw.meta": { enabled: false } },
    });
    const result = await call(router.getEnabledStrategies, undefined, {
      context: createMockRpcContext({ user: undefined }),
    });
    expect(result.map((s) => s.id)).not.toContain("acme.pw");
  });
});

describe("getStrategies (admin)", () => {
  it("serves the config version, instructions and URLs from the declaration", async () => {
    const registry = fixtureRegistry({
      strategies: [
        fixtureStrategy({
          id: "acme.sso",
          label: "Acme SSO",
          config: new Versioned({
            version: 1,
            schema: z.object({ url: z.string().default("").describe("Url") }),
          }),
          adminInstructions: "static",
          setup: async ({ baseUrl }) => ({
            urls: [{ id: "cb", label: "Callback", url: `${baseUrl}/cb` }],
            instructions: `Register ${baseUrl}/cb`,
          }),
        }),
      ],
    });
    process.env.BASE_URL = "https://cs.example.com/";
    const router = makeRouter({ registry });
    const [entry] = await call(router.getStrategies, undefined, {
      context: createMockRpcContext({ user: admin }),
    });
    expect(entry).toMatchObject({
      id: "acme.sso",
      label: "Acme SSO",
      kind: "external",
      configVersion: 1,
      adminInstructions: "Register https://cs.example.com/cb",
      setupUrls: [
        { id: "cb", label: "Callback", url: "https://cs.example.com/cb" },
      ],
    });
  });
});

describe("updateStrategy lifecycle", () => {
  const strategyWith = (onConfigChanged: () => void | Promise<void>) =>
    fixtureRegistry({
      strategies: [
        fixturePasswordStrategy(),
        fixtureStrategy({ id: "acme.sso", onConfigChanged }),
      ],
    });

  it("tells the strategy its config changed after the save and before the reload", async () => {
    const order: string[] = [];
    const onConfigChanged = mock(() => {
      order.push("changed");
    });
    const router = makeRouter({
      registry: strategyWith(onConfigChanged),
      reload: async () => {
        order.push("reload");
      },
    });
    await call(
      router.updateStrategy,
      { id: "acme.sso", enabled: true, config: { enabled: true } },
      { context: createMockRpcContext({ user: admin }) },
    );
    expect(onConfigChanged).toHaveBeenCalledTimes(1);
    expect(order).toEqual(["changed", "reload"]);
  });

  it("does not fail the save when the strategy's hook throws", async () => {
    const router = makeRouter({
      registry: strategyWith(() => {
        throw new Error("pool stuck");
      }),
    });
    const result = await call(
      router.updateStrategy,
      { id: "acme.sso", enabled: true },
      { context: createMockRpcContext({ user: admin }) },
    );
    expect(result).toEqual({ success: true });
  });
});

describe("service calls are scoped to the caller's own strategy", () => {
  const registry = fixtureRegistry({
    strategies: [
      fixturePasswordStrategy(),
      fixtureStrategy({ id: "auth-acme.one" }),
      fixtureStrategy({ id: "auth-acme.two" }),
      fixtureStrategy({ id: "auth-other.one" }),
    ],
    ownerOf: {
      credential: "auth-credential",
      "auth-acme.one": "auth-acme",
      "auth-acme.two": "auth-acme",
      "auth-other.one": "auth-other",
    },
  });
  const service = (pluginId: string) =>
    createMockRpcContext({ user: { type: "service", pluginId } as never });

  it("upsertExternalUser refuses another plugin's provider, including the password accounts", async () => {
    const router = makeRouter({ registry });
    for (const providerId of ["credential", "auth-other.one", "nope"]) {
      await expect(
        call(
          router.upsertExternalUser,
          {
            email: "x@example.com",
            name: "X",
            providerId,
            accountId: "x",
            password: "p",
          },
          { context: service("auth-acme") },
        ),
      ).rejects.toThrow(/has no external sign-in strategy/);
    }
  });

  it("upsertExternalUser refuses a provider that is not an external strategy", async () => {
    const router = makeRouter({ registry });
    await expect(
      call(
        router.upsertExternalUser,
        {
          email: "x@example.com",
          name: "X",
          providerId: "credential",
          accountId: "x",
          password: "p",
        },
        { context: service("auth-credential") },
      ),
    ).rejects.toThrow(/has no external sign-in strategy/);
  });

  it("getOwnStrategyConfig needs strategyId when a plugin owns several", async () => {
    const router = makeRouter({
      registry,
      stored: { "auth-acme.two": { enabled: true } },
    });
    await expect(
      call(router.getOwnStrategyConfig, undefined, {
        context: service("auth-acme"),
      }),
    ).rejects.toThrow(/registered 2 strategies; pass strategyId/);
    const result = await call(
      router.getOwnStrategyConfig,
      { strategyId: "auth-acme.two" },
      { context: service("auth-acme") },
    );
    expect(result.config).toEqual({ enabled: true });
  });

  it("getOwnStrategyConfig reports a method nobody has set up as off", async () => {
    const router = makeRouter({ registry });
    expect(
      await call(
        router.getOwnStrategyConfig,
        { strategyId: "auth-acme.two" },
        { context: service("auth-acme") },
      ),
    ).toEqual({ config: {}, enabled: false });
  });

  it("getOwnStrategyConfig never serves another plugin's strategy", async () => {
    const router = makeRouter({
      registry,
      stored: { "auth-other.one": { enabled: true } },
    });
    await expect(
      call(
        router.getOwnStrategyConfig,
        { strategyId: "auth-other.one" },
        { context: service("auth-acme") },
      ),
    ).rejects.toThrow(/No strategy found/);
  });
});

describe("createCredentialUser needs the declared password strategy", () => {
  it("is refused when no local-credential strategy is installed", async () => {
    const router = makeRouter({
      registry: fixtureRegistry({
        strategies: [fixtureStrategy({ id: "acme.sso" })],
      }),
    });
    await expect(
      call(
        router.createCredentialUser,
        { email: "a@example.com", name: "A", password: "ValidPass123" },
        { context: createMockRpcContext({ user: admin }) },
      ),
    ).rejects.toThrow("not enabled");
  });
});

describe("searchResources serves the rich resolver result", () => {
  it("passes subtitle, url, icon, archived and the total through", async () => {
    const search = mock(async () => ({
      items: [
        {
          id: "sys-1",
          name: "Checkout",
          subtitle: "Payments",
          url: "/systems/sys-1",
          icon: "Server" as const,
          archived: false,
        },
      ],
      total: 134,
    }));
    const router = createAuthRouter(
      db(),
      fixtureRegistry({ strategies: [] }),
      async () => {},
      configStoring({}),
      { getAccessRules: () => [] },
      () => undefined,
      undefined,
      { get: () => ({ resolve: async () => new Map(), search }) as never },
    );
    const result = await call(
      router.searchResources,
      { resourceType: "catalog.system", query: "check", limit: 1 },
      { context: createMockRpcContext({ user: admin }) },
    );
    expect(search).toHaveBeenCalledWith({ query: "check", limit: 1 });
    expect(result).toEqual({
      results: [
        {
          id: "sys-1",
          name: "Checkout",
          subtitle: "Payments",
          url: "/systems/sys-1",
          icon: "Server",
          archived: false,
        },
      ],
      total: 134,
    });
  });
});
