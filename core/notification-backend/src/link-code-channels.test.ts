import { describe, expect, it } from "bun:test";
import { confirmedLinkCodeChannels } from "./link-code-channels";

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
