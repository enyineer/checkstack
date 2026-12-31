import { describe, expect, it } from "bun:test";
import {
  confirmedLinkCodeChannels,
  createLinkCodeChannelProvider,
} from "./link-code-channels";

const smtp = {
  qualifiedId: "smtp.email",
  displayName: "Email",
  contactResolution: { type: "auth-email" as const },
};
const teams = {
  qualifiedId: "teams.teams",
  displayName: "Microsoft Teams",
  contactResolution: { type: "oauth-link" as const },
};
const telegram = {
  qualifiedId: "telegram.telegram",
  displayName: "Telegram",
  contactResolution: { type: "user-config" as const, field: "chatId" },
};
const slackWebhook = {
  qualifiedId: "slack.slack",
  displayName: "Slack",
  contactResolution: { type: "user-config" as const, field: "webhookUrl" },
};
const all = [smtp, teams, telegram, slackWebhook];
const enabled = new Set(all.map((s) => s.qualifiedId));

describe("confirmedLinkCodeChannels", () => {
  it("email goes ONLY to the verified address auth passes", () => {
    const withVerified = confirmedLinkCodeChannels({
      strategies: [smtp],
      enabledStrategyIds: enabled,
      preferences: new Map(),
      identities: [],
      verifiedEmail: "jane@acme.com",
    });
    expect(withVerified).toEqual([
      {
        id: "email:smtp.email",
        kind: "email",
        // The channel is only the verified address: auth drops it without one.
        requiresVerifiedEmail: true,
        label: "Email",
        strategyQualifiedId: "smtp.email",
        contact: "jane@acme.com",
      },
    ]);
    expect(
      confirmedLinkCodeChannels({
        strategies: [smtp],
        enabledStrategyIds: enabled,
        preferences: new Map(),
        identities: [],
        verifiedEmail: undefined,
      }),
    ).toEqual([]);
  });

  it("offers an OAuth-linked channel", () => {
    const channels = confirmedLinkCodeChannels({
      strategies: [teams],
      enabledStrategyIds: enabled,
      preferences: new Map([["teams.teams", { externalId: "aad-123" }]]),
      identities: [],
      verifiedEmail: undefined,
    });
    expect(channels.map((c) => [c.id, c.contact])).toEqual([["chat:teams.teams", "aad-123"]]);
  });

  it("offers a typed chat contact only when a code-linked chat identity proves it", () => {
    const preferences = new Map([
      ["telegram.telegram", { userConfig: { chatId: "4242" } }],
      ["slack.slack", { userConfig: { webhookUrl: "https://hooks.slack.com/x" } }],
    ]);
    expect(
      confirmedLinkCodeChannels({
        strategies: [telegram, slackWebhook],
        enabledStrategyIds: enabled,
        preferences,
        identities: [],
        verifiedEmail: undefined,
      }),
    ).toEqual([]);
    expect(
      confirmedLinkCodeChannels({
        strategies: [telegram, slackWebhook],
        enabledStrategyIds: enabled,
        preferences,
        identities: [
          { strategyQualifiedId: "telegram.telegram", externalUserId: "4242" },
          // A linked identity on another channel proves nothing here.
          { strategyQualifiedId: "slack.slack", externalUserId: "U1" },
        ],
        verifiedEmail: undefined,
      }).map((c) => c.id),
    ).toEqual(["chat:telegram.telegram"]);
    // A typed contact that differs from the linked identity is not offered.
    expect(
      confirmedLinkCodeChannels({
        strategies: [telegram],
        enabledStrategyIds: enabled,
        preferences,
        identities: [{ strategyQualifiedId: "telegram.telegram", externalUserId: "9999" }],
        verifiedEmail: undefined,
      }),
    ).toEqual([]);
  });

  it("offers a personal channel (Backstage) only with an address the person proved", () => {
    const backstage = {
      qualifiedId: "backstage.backstage",
      displayName: "Backstage",
      contactResolution: { type: "identity" as const },
    };
    const base = {
      strategies: [backstage],
      enabledStrategyIds: new Set([backstage.qualifiedId]),
      preferences: new Map(),
      identities: [],
      verifiedEmail: undefined,
    };
    expect(confirmedLinkCodeChannels(base)).toEqual([]);
    expect(
      confirmedLinkCodeChannels({
        ...base,
        personalContacts: [
          { strategyQualifiedId: "backstage.backstage", contact: "user:default/jane" },
        ],
      }),
    ).toEqual([
      {
        id: "personal:backstage.backstage",
        kind: "chat",
        label: "Backstage",
        strategyQualifiedId: "backstage.backstage",
        contact: "user:default/jane",
      },
    ]);
    // A proven address on another channel proves nothing here.
    expect(
      confirmedLinkCodeChannels({
        ...base,
        personalContacts: [{ strategyQualifiedId: "other.other", contact: "x" }],
      }),
    ).toEqual([]);
  });

  it("skips channels an administrator has not enabled and configured", () => {
    expect(
      confirmedLinkCodeChannels({
        strategies: all,
        enabledStrategyIds: new Set(),
        preferences: new Map([["teams.teams", { externalId: "aad-123" }]]),
        identities: [],
        verifiedEmail: "jane@acme.com",
      }),
    ).toEqual([]);
  });
});

describe("createLinkCodeChannelProvider (the auth contract)", () => {
  const strategy = (send: () => Promise<{ ok: boolean; error?: string }>) =>
    ({
      qualifiedId: "smtp.email",
      label: "Email",
      contactResolution: { type: "auth-email" },
      userConfig: undefined,
      send,
    }) as never;
  const providerFor = ({
    send,
    configured = true,
    broken = [],
  }: {
    /** Further channels whose stored settings cannot be read. */
    broken?: string[];
    send: () => Promise<{ ok: boolean; error?: string }>;
    configured?: boolean;
  }) =>
    createLinkCodeChannelProvider({
      strategies: () => [
        strategy(send),
        ...broken.map((qualifiedId) => ({
          ...(strategy(send) as object),
          qualifiedId,
        })),
      ] as never,
      strategyService: {
        getStrategySettings: async () =>
          new Map([
            [
              "smtp.email",
              {
                meta: { enabled: true },
                config: configured ? {} : undefined,
                layoutConfig: undefined,
                unreadable: false,
              },
            ],
            ...broken.map((id) => [
              id,
              { meta: { enabled: false }, unreadable: true },
            ]),
          ] as never),
        getUserPreferences: async () => new Map(),
        getStrategyConfig: async () => (configured ? {} : undefined),
        getLayoutConfig: async () => undefined,
        getUserPreference: async () => undefined,
      } as never,
      listIdentities: async () => [],
      listPersonalContacts: async () => [],
      getUserName: async () => "Jane",
      logger: { info() {}, warn() {}, error() {}, debug() {} } as never,
    });
  const message = { title: "Code", body: "123 456", action: { label: "Not me", url: "https://x" } };

  it("has a stable id and marks the email channel as backed by the verified address", async () => {
    const provider = providerFor({ send: async () => ({ ok: true }) });
    expect(provider.id).toBe("notification");
    expect(
      await provider.listChannels({ userId: "u", verifiedEmail: "jane@acme.com" }),
    ).toEqual([
      {
        id: "email:smtp.email",
        kind: "email",
        label: "Email",
        requiresVerifiedEmail: true,
      },
    ]);
  });

  it("still lists the working channels when the settings of another cannot be read", async () => {
    const provider = providerFor({
      send: async () => ({ ok: true }),
      broken: ["old.email"],
    });
    const channels = await provider.listChannels({
      userId: "u",
      verifiedEmail: "jane@acme.com",
    });
    expect(channels.map((channel) => channel.id)).toEqual(["email:smtp.email"]);
  });

  it("answers with structured failure codes, never a free-text error", async () => {
    const base = { userId: "u", verifiedEmail: "jane@acme.com", message };
    expect(
      await providerFor({ send: async () => ({ ok: true }) }).deliver({
        ...base,
        channelId: "email:smtp.email",
      }),
    ).toEqual({ ok: true });
    expect(
      await providerFor({ send: async () => ({ ok: true }) }).deliver({
        ...base,
        channelId: "email:nope",
      }),
    ).toEqual({ ok: false, code: "unknown-channel" });
    expect(
      await providerFor({
        send: async () => ({ ok: false, error: "550 mailbox full" }),
      }).deliver({ ...base, channelId: "email:smtp.email" }),
    ).toEqual({ ok: false, code: "delivery-failed", message: "550 mailbox full" });
    expect(
      await providerFor({
        send: async () => {
          throw new Error("connection reset");
        },
      }).deliver({ ...base, channelId: "email:smtp.email" }),
    ).toMatchObject({ ok: false, code: "delivery-failed" });
  });
});
