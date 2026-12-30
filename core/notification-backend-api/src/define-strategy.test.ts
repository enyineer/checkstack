import { afterEach, beforeEach, describe, expect, it, jest } from "bun:test";
import { z } from "zod";
import { Versioned, type Logger } from "@checkstack/common";
import {
  defineNotificationStrategy,
  NOTIFICATION_SEND_TIMEOUT_MS,
  NotificationConfigInvalidError,
} from "./define-strategy";
import type {
  ErasedNotificationSendContext,
  NotificationStrategy,
} from "./strategy";
import { markdownMessageFormat } from "./message-format";

const logger = {
  debug() {},
  info() {},
  warn() {},
  error() {},
} as unknown as Logger;

const configSchema = z.object({
  token: z.string().max(100),
  channel: z.string().max(100).default("#general"),
});
const userConfigSchema = z.object({ handle: z.string().max(100) });
const layoutSchema = z.object({ color: z.string().max(20).default("#000") });

type Config = z.infer<typeof configSchema>;
type UserConfig = z.infer<typeof userConfigSchema>;
type Layout = z.infer<typeof layoutSchema>;

function recordingStrategy() {
  const seen: Array<{ config: Config; user?: UserConfig; layout?: Layout }> =
    [];
  const strategy: NotificationStrategy<Config, UserConfig, Layout> = {
    id: "chat",
    label: "Chat",
    messageFormat: markdownMessageFormat,
    contactResolution: { type: "oauth-link" },
    capabilities: { digest: true, interactions: true, oauth: true },
    config: new Versioned({ version: 1, schema: configSchema }),
    userConfig: new Versioned({ version: 1, schema: userConfigSchema }),
    layoutConfig: new Versioned({ version: 1, schema: layoutSchema }),
    send: async ({ strategyConfig, userConfig, layoutConfig }) => {
      seen.push({
        config: strategyConfig,
        user: userConfig,
        layout: layoutConfig,
      });
      return { ok: true };
    },
    sendDigest: async ({ strategyConfig }) => {
      seen.push({ config: strategyConfig });
      return { ok: true };
    },
    interactions: {
      isEnabled: ({ strategyConfig }) => strategyConfig.token.startsWith("x"),
      handle: async () => ({
        kind: "respond",
        response: { status: 200, body: "" },
      }),
    },
    oauth: {
      client: ({ config }) => ({
        clientId: `id-${config.token}`,
        clientSecret: `secret-${config.token}`,
      }),
      endpoints: ({ config }) => ({
        authorizationUrl: `https://auth.example.test/${config.channel}`,
        tokenUrl: "https://auth.example.test/token",
      }),
      scopes: [],
      parseTokenResponse: () => ({ externalId: "ext" }),
    },
  };
  return { strategy, seen };
}

function context(
  overrides: Partial<ErasedNotificationSendContext> = {},
): ErasedNotificationSendContext {
  return {
    user: { userId: "u1" },
    contact: "@u1",
    notification: { title: "Hi", importance: "info", type: "test" },
    strategyConfig: { token: "xyz" },
    userConfig: { handle: "@u1" },
    layoutConfig: undefined,
    logger,
    ...overrides,
  };
}

describe("defineNotificationStrategy", () => {
  it("parses every config through the strategy's schemas before send runs", async () => {
    const { strategy, seen } = recordingStrategy();
    const erased = defineNotificationStrategy(strategy);

    await erased.send(context({ layoutConfig: {} }));

    expect(seen).toEqual([
      {
        config: { token: "xyz", channel: "#general" },
        user: { handle: "@u1" },
        layout: { color: "#000" },
      },
    ]);
  });

  it("keeps an absent user or layout config absent", async () => {
    const { strategy, seen } = recordingStrategy();
    await defineNotificationStrategy(strategy).send(
      context({ userConfig: undefined, layoutConfig: undefined }),
    );
    expect(seen[0]?.user).toBeUndefined();
    expect(seen[0]?.layout).toBeUndefined();
  });

  it("rejects an invalid config instead of handing it to the typed send", async () => {
    const { strategy, seen } = recordingStrategy();
    const erased = defineNotificationStrategy(strategy);

    const error = await erased
      .send(context({ strategyConfig: { token: 12345 } }))
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(NotificationConfigInvalidError);
    expect(String(error)).toContain("token");
    expect(String(error)).not.toContain("12345");
    expect(seen).toHaveLength(0);
  });

  it("parses the digest, interaction and OAuth configs the same way", async () => {
    const { strategy, seen } = recordingStrategy();
    const erased = defineNotificationStrategy(strategy);

    await erased.sendDigest?.({
      user: { userId: "u1" },
      contact: "@u1",
      digest: {
        reason: "daily",
        items: [],
        totalCount: 0,
        importance: "info",
        windowStart: "2026-01-01T00:00:00Z",
        windowEnd: "2026-01-02T00:00:00Z",
      },
      strategyConfig: { token: "abc" },
      userConfig: undefined,
      layoutConfig: undefined,
      logger,
    });
    expect(seen[0]?.config).toEqual({ token: "abc", channel: "#general" });

    expect(
      erased.interactions?.isEnabled({ strategyConfig: { token: "xy" } }),
    ).toBe(true);
    // An unparseable (or unconfigured) channel never renders buttons.
    expect(erased.interactions?.isEnabled({ strategyConfig: undefined })).toBe(
      false,
    );

    expect(await erased.oauth?.client({ config: { token: "t" } })).toEqual({
      clientId: "id-t",
      clientSecret: "secret-t",
    });
    expect(await erased.oauth?.endpoints({ config: { token: "t" } })).toEqual({
      authorizationUrl: "https://auth.example.test/#general",
      tokenUrl: "https://auth.example.test/token",
    });
    await expect(
      Promise.resolve().then(() => erased.oauth?.client({ config: {} })),
    ).rejects.toBeInstanceOf(NotificationConfigInvalidError);
  });

  it("keeps the metadata and resolves every capability flag", () => {
    const { strategy } = recordingStrategy();
    const erased = defineNotificationStrategy(strategy);
    expect(erased.id).toBe("chat");
    expect(erased.contactResolution).toEqual({ type: "oauth-link" });
    expect(erased.messageFormat).toBe(markdownMessageFormat);
    expect(erased.capabilities).toEqual({
      digest: true,
      interactions: true,
      connectionTest: false,
      team: false,
      personal: false,
      oauth: true,
      threads: false,
      images: false,
      urgentPage: false,
      requiresPublicBaseUrl: false,
    });
  });

  it("rejects a send typed against a different shape (compile-time)", () => {
    defineNotificationStrategy({
      id: "mismatch",
      label: "Mismatch",
      messageFormat: markdownMessageFormat,
      contactResolution: { type: "auth-email" },
      config: new Versioned({ version: 1, schema: configSchema }),
      // @ts-expect-error send must take the schema's config shape, not a hand-written one.
      send: async ({
        strategyConfig,
      }: {
        strategyConfig: { apiKey: number };
      }) => ({
        ok: strategyConfig.apiKey > 0,
      }),
    });

    const typed: NotificationStrategy<Config> = {
      id: "typed",
      label: "Typed",
      messageFormat: markdownMessageFormat,
      contactResolution: { type: "auth-email" },
      config: new Versioned({ version: 1, schema: configSchema }),
      send: async ({ strategyConfig }) => {
        // @ts-expect-error a field the config schema does not declare is a compile error.
        void strategyConfig.apiKey;
        return { ok: true };
      },
    };
    expect(defineNotificationStrategy(typed).id).toBe("typed");
  });

  describe("personal addresses", () => {
    const addressSchema = z.object({ ref: z.string().regex(/^user:/) });
    type Address = z.infer<typeof addressSchema>;

    function personalStrategy() {
      const calls: string[] = [];
      const strategy: NotificationStrategy<
        Config,
        undefined,
        undefined,
        undefined,
        Address
      > = {
        id: "dir",
        label: "Directory",
        messageFormat: markdownMessageFormat,
        capabilities: { personal: true },
        contactResolution: { type: "identity" },
        config: new Versioned({ version: 1, schema: configSchema }),
        personal: {
          address: addressSchema,
          describe: ({ address }) => address.ref,
          contact: ({ address }) => address.ref.toUpperCase(),
          parseInput: ({ input, config }) =>
            input.startsWith("user:")
              ? { ref: `${input}@${config.channel}` }
              : undefined,
          login: ({ config }) => ({
            discoveryUrl: `https://${config.token}/.well-known/openid-configuration`,
            client: { type: "static", clientId: "checkstack" },
            toAddress: ({ claims }) => ({ ref: String(claims.sub) }),
          }),
          directory: {
            fields: { email: "Email" },
            emailField: "email",
            list: async ({ config }) => {
              calls.push(`list:${config.channel}`);
              return { entries: [] };
            },
            lookup: async ({ address, config }) => {
              calls.push(`lookup:${address.ref}:${config.channel}`);
              return undefined;
            },
          },
          legacy: {
            fromUserConfig: ({ userConfig, config }) =>
              typeof userConfig.entityRef === "string"
                ? { ref: `${userConfig.entityRef}${config.channel}` }
                : undefined,
          },
        },
        send: async () => ({ ok: true }),
      };
      return { strategy, calls };
    }

    it("parses the address and config before the typed functions run", async () => {
      const { strategy, calls } = personalStrategy();
      const personal = defineNotificationStrategy(strategy).personal;
      expect(personal?.contact({ address: { ref: "user:jane" } })).toBe(
        "USER:JANE",
      );
      expect(() =>
        personal?.contact({ address: { ref: "group:x" } }),
      ).toThrow();
      expect(
        personal?.parseInput({ input: "user:a", config: { token: "t" } }),
      ).toEqual({
        ref: "user:a@#general",
      });
      await personal?.directory?.list({
        config: { token: "t" },
        fields: [],
        logger,
      });
      await personal?.directory?.lookup({
        config: { token: "t" },
        address: { ref: "user:b" },
        fields: [],
        logger,
      });
      expect(calls).toEqual(["list:#general", "lookup:user:b:#general"]);
      expect(
        personal?.login?.({ config: { token: "bs.example" } })?.discoveryUrl,
      ).toBe("https://bs.example/.well-known/openid-configuration");
      expect(
        personal?.legacy?.fromUserConfig?.({
          userConfig: { entityRef: "user:x" },
          config: { token: "t" },
        }),
      ).toEqual({ ref: "user:x#general" });
    });

    it("refuses an identity strategy without a personal address", () => {
      expect(() =>
        defineNotificationStrategy({
          id: "broken",
          label: "Broken",
          messageFormat: markdownMessageFormat,
          contactResolution: { type: "identity" },
          config: new Versioned({ version: 1, schema: configSchema }),
          send: async () => ({ success: true }),
        } as unknown as NotificationStrategy<Config>),
      ).toThrow(/personal/);
    });

    it("types the address from the schema (compile-time)", () => {
      const strategy: NotificationStrategy<
        Config,
        undefined,
        undefined,
        undefined,
        Address
      > = {
        id: "typed-address",
        label: "Typed",
        messageFormat: markdownMessageFormat,
        contactResolution: { type: "identity" },
        config: new Versioned({ version: 1, schema: configSchema }),
        personal: {
          address: addressSchema,
          // @ts-expect-error the address has no `email`; it is typed from the schema.
          describe: ({ address }) => address.email,
          contact: ({ address }) => address.ref,
          parseInput: () => undefined,
        },
        send: async () => ({ ok: true }),
      };
      expect(strategy.id).toBe("typed-address");
    });
  });
});

describe("defineNotificationStrategy: declared capabilities", () => {
  const base = {
    id: "caps",
    label: "Caps",
    messageFormat: markdownMessageFormat,
    contactResolution: { type: "auth-email" },
    config: new Versioned({ version: 1, schema: configSchema }),
    send: async () => ({ ok: true }),
  } satisfies NotificationStrategy<Config>;

  it("rejects an implemented member whose flag is not declared", () => {
    expect(() =>
      defineNotificationStrategy({
        ...base,
        sendDigest: async () => ({ ok: true }),
      }),
    ).toThrow(/capabilities\.digest/);
  });

  it("rejects a declared flag with no member behind it", () => {
    expect(() =>
      defineNotificationStrategy({
        ...base,
        capabilities: { interactions: true },
      }),
    ).toThrow(/capabilities\.interactions/);
  });

  it("rejects an unusable maxBodyLength", () => {
    expect(() =>
      defineNotificationStrategy({
        ...base,
        capabilities: { maxBodyLength: 0 },
      }),
    ).toThrow(/maxBodyLength/);
  });

  it("carries the purely declared flags through", () => {
    const erased = defineNotificationStrategy({
      ...base,
      capabilities: {
        threads: true,
        images: true,
        urgentPage: true,
        maxBodyLength: 4000,
      },
    });
    expect(erased.capabilities).toMatchObject({
      threads: true,
      images: true,
      urgentPage: true,
      maxBodyLength: 4000,
      digest: false,
    });
  });

  it("requires a message format", () => {
    expect(() =>
      defineNotificationStrategy({
        ...base,
        messageFormat: undefined as unknown as typeof markdownMessageFormat,
      }),
    ).toThrow(/messageFormat/);
  });

  it("parses the config for the connection test and the config-changed hook", async () => {
    const seen: string[] = [];
    const erased = defineNotificationStrategy({
      ...base,
      capabilities: { connectionTest: true },
      testConnection: async ({ config }) => {
        seen.push(`test:${config.channel}`);
        return { ok: true, message: "fine" };
      },
      onConfigChanged: async ({ config }) => {
        seen.push(`changed:${config.channel}`);
      },
      dispose: () => {
        seen.push("disposed");
      },
    });
    expect(
      await erased.testConnection?.({ config: { token: "t" }, logger }),
    ).toEqual({ ok: true, message: "fine" });
    await erased.onConfigChanged?.({ config: { token: "t" }, logger });
    await erased.dispose?.();
    expect(seen).toEqual(["test:#general", "changed:#general", "disposed"]);
  });

  it("refuses an OAuth-link strategy without an oauth config", () => {
    expect(() =>
      defineNotificationStrategy({
        ...base,
        contactResolution: { type: "oauth-link" },
      } as unknown as NotificationStrategy<Config>),
    ).toThrow(/oauth/);
  });

  it("keeps a custom contact resolution the channel supplies", async () => {
    const erased = defineNotificationStrategy({
      ...base,
      contactResolution: {
        type: "custom",
        resolve: ({ user }) => (user.email ? `mail:${user.email}` : undefined),
      },
    });
    const resolution = erased.contactResolution;
    expect(resolution.type).toBe("custom");
    if (resolution.type === "custom") {
      expect(
        await resolution.resolve({
          user: { userId: "u", email: "a@b.c" },
          preference: undefined,
        }),
      ).toBe("mail:a@b.c");
    }
  });
});

describe("defineNotificationStrategy: team destinations", () => {
  const addressSchema = z.object({ room: z.string().min(1).max(100) });
  type Address = z.infer<typeof addressSchema>;

  function teamStrategy() {
    const listed: Config[] = [];
    const strategy: NotificationStrategy<
      Config,
      UserConfig,
      undefined,
      Address
    > = {
      id: "rooms",
      label: "Rooms",
      messageFormat: markdownMessageFormat,
      capabilities: { team: true },
      contactResolution: { type: "user-config", field: "handle" },
      config: new Versioned({ version: 1, schema: configSchema }),
      userConfig: new Versioned({ version: 1, schema: userConfigSchema }),
      send: async () => ({ ok: true }),
      team: {
        address: new Versioned({ version: 1, schema: addressSchema }),
        describe: ({ address }) => `#${address.room}`,
        toRecipient: ({ address }) => ({
          contact: address.room,
          userConfig: { handle: address.room },
        }),
        list: async ({ strategyConfig, query }) => {
          listed.push(strategyConfig);
          return [{ address: { room: query }, label: `#${query}` }];
        },
        canList: ({ strategyConfig }) => strategyConfig.token !== undefined,
      },
    };
    return { strategy, listed };
  }

  it("parses the strategy config for canList", () => {
    const erased = defineNotificationStrategy(teamStrategy().strategy);
    expect(erased.team?.canList?.({ strategyConfig: { token: "abc" } })).toBe(
      true,
    );
  });

  it("parses the stored address before the typed functions run", () => {
    const erased = defineNotificationStrategy(teamStrategy().strategy);
    expect(erased.team?.describe({ address: { room: "ops" } })).toBe("#ops");
    expect(erased.team?.toRecipient({ address: { room: "ops" } })).toEqual({
      contact: "ops",
      userConfig: { handle: "ops" },
    });
    expect(() => erased.team?.describe({ address: { room: 42 } })).toThrow(
      NotificationConfigInvalidError,
    );
  });

  it("parses the strategy config for the picker", async () => {
    const { strategy, listed } = teamStrategy();
    const erased = defineNotificationStrategy(strategy);
    const options = await erased.team?.list?.({
      strategyConfig: { token: "abc" },
      query: "pay",
      logger,
    });
    expect(options).toEqual([{ address: { room: "pay" }, label: "#pay" }]);
    expect(listed).toEqual([{ token: "abc", channel: "#general" }]);
  });

  it("has no team support unless the strategy declares it", () => {
    expect(
      defineNotificationStrategy(recordingStrategy().strategy).team,
    ).toBeUndefined();
  });

  it("rejects a team address typed against another shape (compile-time)", () => {
    const strategy: NotificationStrategy<
      Config,
      UserConfig,
      undefined,
      Address
    > = {
      ...teamStrategy().strategy,
      team: {
        address: new Versioned({ version: 1, schema: addressSchema }),
        // @ts-expect-error the address has `room`, not `channelId`.
        describe: ({ address }: { address: { channelId: string } }) =>
          address.channelId,
        toRecipient: ({ address }) => ({
          contact: address.room,
          userConfig: undefined,
        }),
      },
    };
    expect(strategy.id).toBe("rooms");
  });
});

describe("send timeout", () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it("a channel that never answers fails as retryable", async () => {
    const { strategy } = recordingStrategy();
    const erased = defineNotificationStrategy({
      ...strategy,
      send: () => new Promise(() => {}),
      sendDigest: () => new Promise(() => {}),
    });
    const context = {
      user: { userId: "u1" },
      contact: "c",
      strategyConfig: { token: "t" },
      userConfig: { handle: "h" },
      layoutConfig: undefined,
      logger,
    };
    const sending = erased.send({
      ...context,
      notification: { title: "t", importance: "info", type: "n" },
    });
    jest.advanceTimersByTime(NOTIFICATION_SEND_TIMEOUT_MS);
    const sent = await sending;
    expect(sent).toMatchObject({ ok: false, failure: "retryable" });
    const sendingDigest = erased.sendDigest!({
      ...context,
      digest: {
        reason: "daily",
        items: [],
        totalCount: 0,
        importance: "info",
        windowStart: new Date(0).toISOString(),
        windowEnd: new Date(0).toISOString(),
      },
    });
    jest.advanceTimersByTime(NOTIFICATION_SEND_TIMEOUT_MS);
    const digest = await sendingDigest;
    expect(digest).toMatchObject({ ok: false, failure: "retryable" });
  });
});

describe("a strategy's defaultFilter", () => {
  it("is kept on the registered form and rejected when it is not a filter", () => {
    const { strategy } = recordingStrategy();
    const defaultFilter = { send: "on-call", minImportance: "info", includeRecoveries: false } as const;
    expect(defineNotificationStrategy({ ...strategy, defaultFilter }).defaultFilter).toEqual(defaultFilter);
    expect(defineNotificationStrategy(strategy).defaultFilter).toBeUndefined();
    expect(() =>
      defineNotificationStrategy({
        ...strategy,
        // @ts-expect-error "pages" is not a scope
        defaultFilter: { ...defaultFilter, send: "pages" },
      }),
    ).toThrow(/invalid `defaultFilter`: send/);
  });
});
