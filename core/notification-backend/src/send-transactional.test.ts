import {
  markdownMessageFormat,
  type NotificationContactResolution,
  type RegisteredNotificationStrategy,
} from "@checkstack/notification-backend-api";
import { Versioned } from "@checkstack/common";
import { createMockLogger } from "@checkstack/test-utils-backend";
import { describe, expect, it } from "bun:test";
import { z } from "zod";
import { DEFAULT_QUIET_HOURS } from "./delivery-schedule";
import type { ChannelIdentity } from "./interaction-stores";
import { resolveContact } from "./resolve-contact";
import { createSendTransactional } from "./send-transactional";
import type { UserPreferenceConfig } from "./strategy-service";
import { createMemoryDigestStore } from "./test-doubles";

const NO_CAPABILITIES = {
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
} as const;

const userConfig = new Versioned({ version: 1, schema: z.object({ address: z.string() }) });

function build({
  preferences = {},
  identities = [],
  quietNow = false,
  failing = {},
}: {
  /** By channel: `email`, `chat` (a typed address) or `oauth`. */
  preferences?: Record<string, UserPreferenceConfig>;
  identities?: Array<{ channel: string; externalUserId: string }>;
  quietNow?: boolean;
  /** Which read of a channel throws. */
  failing?: Record<string, "meta" | "preference" | "config">;
} = {}) {
  const sent: Array<{ channel: string; contact: string }> = [];
  const make = ({
    id,
    contactResolution,
  }: {
    id: string;
    contactResolution: NotificationContactResolution;
  }): RegisteredNotificationStrategy => ({
    id,
    label: id,
    messageFormat: markdownMessageFormat,
    capabilities: NO_CAPABILITIES,
    config: new Versioned<unknown>({ version: 1, schema: z.object({}) }),
    ...(contactResolution.type === "user-config" ? { userConfig } : {}),
    contactResolution,
    async send({ contact }) {
      sent.push({ channel: id, contact });
      return { ok: true };
    },
    qualifiedId: `test.${id}`,
    ownerPluginId: "test",
    accessRuleId: `test.strategy.${id}.use`,
  });
  const strategies = [
    make({ id: "email", contactResolution: { type: "auth-email" } }),
    make({ id: "chat", contactResolution: { type: "user-config", field: "address" } }),
    make({ id: "oauth", contactResolution: { type: "oauth-link" } }),
  ];
  const fault = (strategyId: string, read: string) => {
    if (failing[strategyId.replace("test.", "")] === read) throw new Error(`no ${read}`);
  };
  const digests = createMemoryDigestStore();
  const send = createSendTransactional({
    logger: createMockLogger(),
    strategyRegistry: { getStrategies: () => strategies },
    strategyService: {
      getStrategyMeta: async (id) => {
        fault(id, "meta");
        return { enabled: true };
      },
      getStrategyConfig: async ({ strategy }) => {
        fault(strategy.qualifiedId, "config");
        return strategy.config.schema.parse({});
      },
      getLayoutConfig: async () => undefined,
      getUserPreference: async (_userId, id) => {
        fault(id, "preference");
        return preferences[id.replace("test.", "")];
      },
    },
    schedule: {
      loadForUsers: async () =>
        new Map([
          [
            "ada",
            {
              quiet: {
                ...DEFAULT_QUIET_HOURS,
                quietHoursEnabled: quietNow,
                quietStart: "00:00",
                quietEnd: "23:59",
              },
              channels: new Map(),
              filters: new Map(),
            },
          ],
        ]),
    },
    digests,
    getUser: async ({ userId }) =>
      userId === "ada" ? { id: "ada", email: "ada@example.com", name: "Ada" } : undefined,
    contactOf: async ({ strategy, userId, userEmail, userPreference }) =>
      resolveContact({ strategy, userId, userEmail, userPreference }),
    listIdentities: async () =>
      identities.map(({ channel, externalUserId }) => ({
        strategyQualifiedId: `test.${channel}`,
        externalUserId,
      })) as ChannelIdentity[],
    listPersonalContacts: async () => [],
    now: () => new Date("2026-03-02T12:00:00Z"),
  });
  return { send, sent, digests };
}

const message = { userId: "ada", notification: { title: "Hi", body: "b" } };
const typed = { enabled: true, userConfig: { address: "room-1" } };
const linked = {
  enabled: true,
  externalId: "U1",
  linkedAt: new Date(0).toISOString(),
};

describe("sendTransactional", () => {
  it("leaves out what the person switched off, the email included", async () => {
    const { send, sent } = build({
      preferences: {
        email: { enabled: false },
        chat: { ...typed, enabled: false },
        oauth: linked,
      },
    });
    const { deliveredCount, results } = await send(message);
    expect(sent).toEqual([{ channel: "oauth", contact: "U1" }]);
    expect(deliveredCount).toBe(1);
    expect(results.filter((r) => !r.success).map((r) => r.error)).toEqual([
      "Switched off by this person",
      "Switched off by this person",
    ]);
  });

  it("`scheduled` holds the message during quiet hours, `direct` does not", async () => {
    const quiet = build({ quietNow: true });
    const held = await quiet.send({ ...message, delivery: "scheduled" });
    expect(quiet.sent).toEqual([]);
    expect(held.deliveredCount).toBe(1);
    expect(held.results.find((r) => r.strategyId === "test.email")).toEqual({
      strategyId: "test.email",
      success: true,
      held: true,
    });
    expect(quiet.digests.rows).toHaveLength(1);
    await quiet.send(message);
    expect(quiet.sent).toHaveLength(1);

    const awake = build();
    await awake.send({ ...message, delivery: "scheduled" });
    expect(awake.sent).toHaveLength(1);
  });

  it("`account` reaches the account email and confirmed channels, never a typed address", async () => {
    const { send, sent } = build({
      preferences: { email: { enabled: false }, chat: typed, oauth: linked },
    });
    const { results } = await send({ ...message, delivery: "account" });
    expect(sent).toEqual([
      { channel: "email", contact: "ada@example.com" },
      { channel: "oauth", contact: "U1" },
    ]);
    expect(results.find((r) => r.strategyId === "test.chat")?.success).toBe(false);
  });

  it("`account` uses a chat address the person proved, unless they switched it off", async () => {
    const identities = [{ channel: "chat", externalUserId: "room-1" }];
    const on = build({ preferences: { chat: typed }, identities });
    await on.send({ ...message, delivery: "account" });
    expect(on.sent.map((s) => s.channel)).toEqual(["email", "chat"]);
    const off = build({ preferences: { chat: { ...typed, enabled: false } }, identities });
    await off.send({ ...message, delivery: "account" });
    expect(off.sent.map((s) => s.channel)).toEqual(["email"]);
  });

  for (const read of ["meta", "preference", "config"] as const) {
    it(`a channel whose stored ${read} cannot be read does not stop the others`, async () => {
      const { send, sent } = build({
        preferences: { oauth: linked },
        failing: { email: read },
      });
      const { results } = await send(message);
      expect(sent.map((s) => s.channel)).toEqual(["oauth"]);
      expect(results.find((r) => r.strategyId === "test.email")).toEqual({
        strategyId: "test.email",
        success: false,
        error: `no ${read}`,
      });
    });
  }

  it("personal settings that no longer validate fail only their channel", async () => {
    const { send, sent } = build({
      preferences: { chat: { enabled: true, userConfig: { address: "x", other: 1 } } },
    });
    await send(message);
    expect(sent.map((s) => s.channel)).toEqual(["email", "chat"]);
    const broken = build({ preferences: { chat: { enabled: true, userConfig: { address: 5 } } } });
    const { results } = await broken.send(message);
    expect(broken.sent.map((s) => s.channel)).toEqual(["email"]);
    expect(results.find((r) => r.strategyId === "test.chat")?.success).toBe(false);
  });

  it("reports an unknown user", async () => {
    const { send } = build();
    expect(await send({ ...message, userId: "nobody" })).toEqual({
      deliveredCount: 0,
      results: [{ strategyId: "none", success: false, error: "User not found" }],
    });
  });
});
