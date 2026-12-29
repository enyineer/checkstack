import {
  markdownMessageFormat,
  type NotificationContactResolution,
  type RegisteredNotificationStrategy,
} from "@checkstack/notification-backend-api";
import { Versioned } from "@checkstack/common";
import { expect, test } from "bun:test";
import { z } from "zod";
import { usersWithoutAlertChannel } from "./alert-channels";
import type { StrategySettings, UserPreferenceConfig } from "./strategy-service";

const strategy = ({
  id,
  contactResolution,
}: {
  id: string;
  contactResolution: NotificationContactResolution;
}): RegisteredNotificationStrategy => ({
  id,
  label: id,
  messageFormat: markdownMessageFormat,
  capabilities: {
    digest: false,
    interactions: false,
    connectionTest: false,
    team: false,
    personal: false,
    oauth: false,
    threads: false,
    images: false,
    urgentPage: false,
    requiresPublicBaseUrl: false,
  },
  config: new Versioned<unknown>({ version: 1, schema: z.object({ token: z.string() }) }),
  contactResolution,
  send: async () => ({ ok: true }),
  qualifiedId: id,
  ownerPluginId: "test",
  accessRuleId: `test.strategy.${id}.use`,
});

const usable: StrategySettings = {
  meta: { enabled: true },
  config: { token: "t" },
  layoutConfig: undefined,
  unreadable: false,
};

const check = ({
  settings,
  preferences = {},
  unreadable = {},
}: {
  /** Channels whose settings of that person cannot be read. */
  unreadable?: Record<string, string>;
  settings: Record<string, StrategySettings>;
  preferences?: Record<string, Record<string, UserPreferenceConfig>>;
}) => {
  const strategies = [
    strategy({ id: "email", contactResolution: { type: "auth-email" } }),
    strategy({ id: "slack", contactResolution: { type: "user-config", field: "url" } }),
    strategy({ id: "backstage", contactResolution: { type: "identity" } }),
  ];
  return usersWithoutAlertChannel({
    userIds: ["ann", "bob", "cid", "ann"],
    strategyRegistry: { getStrategies: () => strategies },
    strategyService: {
      getStrategySettings: async () => new Map(Object.entries(settings)),
      getUserPreferences: async ({ userId, onUnreadable }) => {
        const strategyId = unreadable[userId];
        if (strategyId) {
          const error = new Error("cannot decrypt");
          if (!onUnreadable) throw error;
          onUnreadable({ strategyId, error });
        }
        return new Map(Object.entries(preferences[userId] ?? {}));
      },
    },
    emailOf: async ({ userId }) => `${userId}@example.com`,
    identityContacts: async () => new Map([["cid", "user:cid"]]),
  });
};

test("without an enabled and configured channel nobody is reachable", async () => {
  expect(await check({ settings: {} })).toEqual(["ann", "bob", "cid"]);
  expect(
    await check({
      settings: {
        email: { ...usable, meta: { enabled: false } },
        slack: { ...usable, config: undefined },
        backstage: { ...usable, unreadable: true },
      },
    }),
  ).toEqual(["ann", "bob", "cid"]);
});

test("a channel counts when it has a contact and is not switched off", async () => {
  const url = { url: "https://hooks.example/x" };
  expect(
    await check({
      settings: { slack: usable, backstage: usable },
      preferences: {
        ann: { slack: { enabled: true, userConfig: url } },
        bob: { slack: { enabled: false, userConfig: url } },
      },
    }),
  ).toEqual(["bob"]);
  expect(await check({ settings: { email: usable } })).toEqual([]);
});

test("settings of one person that cannot be read only count against that channel", async () => {
  const settings = { email: usable };
  expect(await check({ settings, unreadable: { ann: "email" } })).toEqual(["ann"]);
  expect(
    await check({
      settings: { ...settings, backstage: usable },
      unreadable: { ann: "backstage" },
    }),
  ).toEqual([]);
});
