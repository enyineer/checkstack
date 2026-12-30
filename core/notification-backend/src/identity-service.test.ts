import { type NotificationSendContext, type NotificationStrategyRegistry, type PersonalDirectoryEntry, type RegisteredNotificationStrategy } from "@checkstack/notification-backend-api";
import { describe, expect, it } from "bun:test";
import { z } from "zod";
import { Versioned, type Logger } from "@checkstack/common";
import {
  createIdentityService,
  isProvenByPerson,
  type UserIdentityFacts,
} from "./identity-service";
import {
  createMemoryIdentitySettingsStore,
  createMemoryIdentityStore,
} from "./identity-test-doubles";
import { createFakeVerificationService } from "./test-doubles";
import type { StrategyService } from "./strategy-service";

const QID = "chat.chat";
const logger = { debug() {}, info() {}, warn() {}, error() {} } as unknown as Logger;
const NOW = new Date("2026-06-01T10:00:00Z");

type Address = { handle: string };

interface Options {
  directory?: Array<{ handle: string; email?: string; uid?: string }> | "down";
  /** Page the directory in slices of this size, cursor = the slice offset. */
  directoryPageSize?: number;
  people?: UserIdentityFacts[];
  savedUserConfig?: Record<string, Record<string, unknown>>;
  enabled?: boolean;
  sendFails?: boolean;
  /** The stored settings of the channel cannot be read. */
  unreadable?: boolean;
  /** A second personal channel, whose settings are fine. */
  otherChannel?: boolean;
  /** People whose stored preference cannot be read. */
  brokenPreferences?: string[];
}

function person(id: string, overrides: Partial<UserIdentityFacts> = {}): UserIdentityFacts {
  return {
    id,
    name: id,
    email: `${id}@corp.example`,
    emailVerified: true,
    emailIsPlaceholder: false,
    ...overrides,
  };
}

function harness(options: Options = {}) {
  const state = {
    directory: options.directory ?? [],
    people: options.people ?? [person("ann"), person("bob")],
  };
  const sends: NotificationSendContext<unknown, unknown, unknown>[] = [];
  const inApp: Array<{ userId: string; title: string }> = [];
  const AddressSchema = z.object({ handle: z.string().min(1) });
  const entryOf = (row: { handle: string; email?: string; uid?: string }): PersonalDirectoryEntry<Address> => ({
    address: { handle: row.handle },
    displayName: row.handle.toUpperCase(),
    values: {
      ...(row.email ? { "profile.email": row.email } : {}),
      ...(row.uid ? { "annotations.uid": row.uid } : {}),
    },
  });
  const strategy = {
    qualifiedId: QID,
    ownerPluginId: "chat",
    label: "Chat",
    icon: "MessageSquare",
    contactResolution: { type: "identity" },
    config: new Versioned({ version: 1, schema: z.object({ baseUrl: z.string() }) }),
    send: async (ctx: NotificationSendContext<unknown, unknown, unknown>) => {
      sends.push(ctx);
      return options.sendFails ? { ok: false, error: "boom" } : { ok: true };
    },
    personal: {
      address: AddressSchema,
      describe: ({ address }: { address: unknown }) => `@${AddressSchema.parse(address).handle}`,
      contact: ({ address }: { address: unknown }) => AddressSchema.parse(address).handle,
      parseInput: ({ input }: { input: string }) =>
        input.startsWith("@") && input.length > 1 ? { handle: input.slice(1) } : undefined,
      inputHint: "@name",
      directory: {
        fields: { "profile.email": "Email", "annotations.uid": "LDAP uid" },
        emailField: "profile.email",
        customField: { prefix: "annotations.", label: "Annotation" },
        list: async ({ cursor }: { cursor?: string } = {}) => {
          if (state.directory === "down") throw new Error("directory unreachable");
          const all = state.directory.map((row) => entryOf(row));
          const size = options.directoryPageSize;
          if (!size) return { entries: all };
          const start = cursor ? Number(cursor) : 0;
          const entries = all.slice(start, start + size);
          const next = start + size < all.length ? String(start + size) : undefined;
          return { entries, ...(next ? { nextCursor: next } : {}) };
        },
        lookup: async ({ address }: { address: unknown }) => {
          if (state.directory === "down") throw new Error("directory unreachable");
          const { handle } = AddressSchema.parse(address);
          const row = state.directory.find((r) => r.handle === handle);
          return row ? entryOf(row) : undefined;
        },
      },
      legacy: {
        fromUserConfig: ({ userConfig }: { userConfig: Record<string, unknown> }) =>
          typeof userConfig.handle === "string" ? { handle: userConfig.handle } : undefined,
        guess: ({ email }: { email: string }) => ({ handle: email.split("@")[0] }),
      },
    },
  } as unknown as RegisteredNotificationStrategy;
  const registry = {
    getStrategy: ({ qualifiedId: id }: { qualifiedId: string }) => (id === QID ? strategy : undefined),
    getStrategies: () => [
      strategy,
      ...(options.otherChannel ? [{ ...strategy, qualifiedId: "other.chat" }] : []),
    ],
  } as unknown as NotificationStrategyRegistry;
  const saved = options.savedUserConfig ?? {};
  const strategyService = {
    getStrategyMeta: async () => ({ enabled: options.enabled ?? true }),
    getStrategyConfig: async () => ({ baseUrl: "https://chat.example" }),
    getStrategySettings: async ({ strategies }: { strategies: RegisteredNotificationStrategy[] }) =>
      new Map(
        strategies.map(({ qualifiedId }) => [
          qualifiedId,
          {
            meta: { enabled: options.enabled ?? true },
            config: { baseUrl: "https://chat.example" },
            unreadable: qualifiedId === QID && (options.unreadable ?? false),
          },
        ]),
      ),
    getUserPreference: async (userId: string) => {
      if (options.brokenPreferences?.includes(userId)) throw new Error("cannot decrypt");
      return saved[userId] ? { enabled: true, userConfig: saved[userId] } : undefined;
    },
    listUserPreferencesForStrategy: async () =>
      Object.entries(saved).map(([userId, userConfig]) => ({
        userId,
        preference: { enabled: true, userConfig },
      })),
  } as unknown as StrategyService;
  const store = createMemoryIdentityStore();
  const settings = createMemoryIdentitySettingsStore();
  const verification = createFakeVerificationService({ now: () => NOW });
  const service = createIdentityService({
    store,
    settings,
    strategyRegistry: registry,
    strategyService,
    verification,
    auth: {
      listUserIdentityFacts: async ({ userIds, providerId }) => ({
        users: state.people
          .filter((p) => !userIds || userIds.includes(p.id))
          .filter((p) => !providerId || p.accountId !== undefined),
      }),
    },
    notifyInApp: async ({ userId, title }) => {
      inApp.push({ userId, title });
    },
    jwksCache: { get: async () => undefined, set: async () => {} },
    logger,
    callbackUrl: "https://checkstack.example/api/notification/identity/callback",
    clientMetadataUrl: (id) => `https://checkstack.example/api/notification/identity/client-metadata/${id}`,
    channelsPath: "/settings/notifications/channels",
    adminChannelsPath: "/settings/notification-routing/channels",
    createFetch: () => {
      throw new Error("no outside calls in this test");
    },
    now: () => NOW,
  });
  return { service, store, settings, verification, sends, inApp, state, strategy };
}

const rowOf = (h: ReturnType<typeof harness>, userId: string) =>
  h.store.rows.find((r) => r.userId === userId);

describe("upgrade import", () => {
  it("keeps an address saved in the old settings as a connected identity", async () => {
    const h = harness({ savedUserConfig: { ann: { handle: "ann.k" } } });
    // Before the import ran, delivery still uses the saved address.
    expect((await h.service.contactsFor({ strategy: h.strategy, userIds: ["ann", "bob"] })).get("ann")).toBe("ann.k");

    expect(await h.service.ensureLegacyImported(h.strategy as never)).toBe(1);
    expect(rowOf(h, "ann")).toMatchObject({ status: "active", source: "legacy", addressKey: "ann.k" });
    // Idempotent: a second run (another pod) imports nothing.
    expect(await h.service.ensureLegacyImported(h.strategy as never)).toBe(0);
    const contacts = await h.service.contactsFor({ strategy: h.strategy, userIds: ["ann", "bob"] });
    expect([...contacts]).toEqual([["ann", "ann.k"]]);
  });

  it("one person's unreadable settings do not hide the addresses of the others", async () => {
    const h = harness({
      savedUserConfig: { ann: { handle: "ann.k" }, bob: { handle: "bob.b" } },
      brokenPreferences: ["ann"],
    });
    const contacts = await h.service.contactsFor({ strategy: h.strategy, userIds: ["ann", "bob"] });
    expect([...contacts]).toEqual([["bob", "bob.b"]]);
  });

  it("never reaches anyone through the old guess before the directory confirmed it", async () => {
    const h = harness();
    const contacts = await h.service.contactsFor({ strategy: h.strategy, userIds: ["ann"] });
    expect(contacts.size).toBe(0);
  });

  it("keeps the old guess where the directory confirms it and suggests otherwise", async () => {
    const h = harness({
      directory: [
        { handle: "ann", email: "ann@corp.example" },
        { handle: "robert", email: "bob@corp.example" },
      ],
    });
    await h.service.syncDirectory({ strategyId: QID });
    expect(rowOf(h, "ann")).toMatchObject({ status: "active", source: "legacy-guess" });
    // bob's guess ("bob") is not his directory address: a suggestion, no send.
    expect(rowOf(h, "bob")).toMatchObject({ status: "suggested", address: { handle: "robert" } });
    expect(h.sends).toHaveLength(0);
    expect(h.inApp.map((m) => m.userId)).toEqual(["bob"]);
    expect((await h.settings.get(QID)).legacyValidatedAt).toBeDefined();
  });
});

describe("confirmation codes", () => {
  it("sends a code to a typed address and connects it once confirmed", async () => {
    const h = harness({ directory: [{ handle: "ann", email: "ann@corp.example" }] });
    const started = await h.service.startCode({
      userId: "ann",
      requester: { name: "Ann" },
      strategyId: QID,
      input: "@ann",
    });
    expect(started).toMatchObject({ status: "sent", sentTo: "@ann" });
    expect(h.sends).toHaveLength(1);
    expect(h.sends[0].contact).toBe("ann");
    const { code, challengeId } = h.verification.issued[0];

    const wrong = await h.service.confirmCode({ userId: "ann", strategyId: QID, challengeId, code: "000000" });
    expect(wrong.status).toBe("wrong-code");
    const ok = await h.service.confirmCode({ userId: "ann", strategyId: QID, challengeId, code });
    expect(ok).toEqual({ status: "connected", address: "@ann" });
    expect(rowOf(h, "ann")).toMatchObject({ status: "active", source: "code" });
  });

  it("refuses an address that is not in the directory or not an address at all", async () => {
    const h = harness({ directory: [] });
    expect(
      (await h.service.startCode({ userId: "ann", requester: { name: "Ann" }, strategyId: QID, input: "@ghost" })).status,
    ).toBe("not-found");
    expect(
      (await h.service.startCode({ userId: "ann", requester: { name: "Ann" }, strategyId: QID, input: "ghost" })).status,
    ).toBe("invalid-input");
    expect(h.sends).toHaveLength(0);
  });

  it("refuses an address another person already uses", async () => {
    const h = harness({ directory: [{ handle: "ann" }] });
    await h.store.upsert({
      row: {
        userId: "bob",
        strategyQualifiedId: QID,
        status: "active",
        address: { handle: "ann" },
        addressKey: "ann",
        source: "code",
        matchedBy: null,
        displayName: null,
        reason: null,
        vouched: false,
        snoozedUntil: null,
        promptedAt: null,
        verifiedAt: NOW,
      },
      now: NOW,
    });
    const started = await h.service.startCode({ userId: "ann", requester: { name: "Ann" }, strategyId: QID, input: "@ann" });
    expect(started.status).toBe("taken");
  });

  it("does not let another user confirm someone's code", async () => {
    const h = harness({ directory: [{ handle: "ann" }] });
    await h.service.startCode({ userId: "ann", requester: { name: "Ann" }, strategyId: QID, input: "@ann" });
    const { code, challengeId } = h.verification.issued[0];
    const result = await h.service.confirmCode({ userId: "bob", strategyId: QID, challengeId, code });
    expect(result.status).toBe("other-user");
    expect(h.store.rows).toHaveLength(0);
  });

  it("reports a channel that cannot deliver the code", async () => {
    const h = harness({ directory: [{ handle: "ann" }], sendFails: true });
    const started = await h.service.startCode({ userId: "ann", requester: { name: "Ann" }, strategyId: QID, input: "@ann" });
    expect(started.status).toBe("send-failed");
  });
});

describe("directory suggestions", () => {
  it("suggests by verified email only, and never on a placeholder email", async () => {
    const h = harness({
      directory: [
        { handle: "a1", email: "ann@corp.example" },
        { handle: "b1", email: "bob@corp.example" },
        { handle: "c1", email: "cid@corp.example" },
      ],
      people: [
        person("ann"),
        person("bob", { emailVerified: false }),
        person("cid", { emailIsPlaceholder: true }),
      ],
    });
    // Skip the upgrade guess so only discovery runs.
    await h.settings.update(QID, (s) => ({ ...s, legacyValidatedAt: NOW.toISOString(), legacyImportedAt: NOW.toISOString() }));
    await h.service.syncDirectory({ strategyId: QID });
    expect(h.store.rows.map((r) => [r.userId, r.status])).toEqual([["ann", "suggested"]]);
    expect(h.inApp).toEqual([{ userId: "ann", title: "We found you in Chat as @a1" }]);
  });

  it("reads every page of a paginated directory before matching", async () => {
    const rows = [1, 2, 3, 4, 5].map((i) => ({ handle: `u${i}`, email: `u${i}@corp.example` }));
    const h = harness({
      directory: rows,
      directoryPageSize: 2,
      people: [1, 2, 3, 4, 5].map((i) => person(`u${i}`)),
    });
    await h.settings.update(QID, (s) => ({ ...s, legacyValidatedAt: NOW.toISOString(), legacyImportedAt: NOW.toISOString() }));
    await h.service.syncDirectory({ strategyId: QID });
    // Page one alone would leave u3, u4 and u5 unsuggested.
    expect(h.store.rows.map((r) => r.userId).sort()).toEqual(["u1", "u2", "u3", "u4", "u5"]);
  });

  it("handles Turn on, Not me and Later", async () => {
    const h = harness({ directory: [{ handle: "a1", email: "ann@corp.example" }, { handle: "b1", email: "bob@corp.example" }] });
    await h.settings.update(QID, (s) => ({ ...s, legacyValidatedAt: NOW.toISOString(), legacyImportedAt: NOW.toISOString() }));
    await h.service.syncDirectory({ strategyId: QID });

    // Not vouched: turning on needs a code first.
    expect((await h.service.respond({ userId: "ann", strategyId: QID, response: "turn-on" })).status).toBe("needs-code");
    // The code goes to the suggested address.
    const started = await h.service.startCode({ userId: "ann", requester: { name: "Ann" }, strategyId: QID });
    expect(started).toMatchObject({ status: "sent", sentTo: "@a1" });

    expect((await h.service.respond({ userId: "bob", strategyId: QID, response: "not-me" })).status).toBe("dismissed");
    await h.service.syncDirectory({ strategyId: QID });
    expect(rowOf(h, "bob")?.status).toBe("declined");

    const later = harness({ directory: [{ handle: "a1", email: "ann@corp.example" }] });
    await later.settings.update(QID, (s) => ({ ...s, legacyValidatedAt: NOW.toISOString(), legacyImportedAt: NOW.toISOString() }));
    await later.service.syncDirectory({ strategyId: QID });
    expect((await later.service.respond({ userId: "ann", strategyId: QID, response: "later" })).status).toBe("snoozed");
    const mine = await later.service.getMine({ userId: "ann" });
    expect(mine[0]).toMatchObject({ status: "suggested", snoozedUntil: expect.any(Date) });
  });

  it("turns on a vouched account-id match without a code", async () => {
    const h = harness({
      directory: [{ handle: "a1", uid: "ann-uid" }],
      people: [person("ann", { accountId: "ann-uid" })],
    });
    await h.settings.update(QID, (s) => ({ ...s, legacyValidatedAt: NOW.toISOString(), legacyImportedAt: NOW.toISOString() }));
    await h.service.updateSettings({
      strategyId: QID,
      discovery: { mode: "account", providerId: "ldap", directoryField: "annotations.uid", vouch: true },
    });
    await h.service.syncDirectory({ strategyId: QID });
    expect(rowOf(h, "ann")).toMatchObject({ status: "suggested", vouched: true });
    expect((await h.service.respond({ userId: "ann", strategyId: QID, response: "turn-on" })).status).toBe("connected");
    expect(rowOf(h, "ann")).toMatchObject({ status: "active", source: "vouched" });
  });

  it("pauses an identity whose address left the directory and resumes it when it is back", async () => {
    const h = harness({ directory: [{ handle: "ann", email: "ann@corp.example" }], people: [person("ann")] });
    await h.service.syncDirectory({ strategyId: QID });
    expect(rowOf(h, "ann")?.status).toBe("active");

    h.state.directory = [{ handle: "other", email: "other@corp.example" }];
    await h.service.syncDirectory({ strategyId: QID });
    expect(rowOf(h, "ann")).toMatchObject({ status: "paused", reason: "not-found" });
    expect(h.inApp.at(-1)?.title).toBe("Chat alerts are paused");
    expect((await h.service.contactsFor({ strategy: h.strategy, userIds: ["ann"] })).size).toBe(0);

    h.state.directory = [{ handle: "ann", email: "ann@corp.example" }];
    await h.service.syncDirectory({ strategyId: QID });
    expect(rowOf(h, "ann")?.status).toBe("active");
  });

  const leftAndReturned = async (between: (h: ReturnType<typeof harness>) => void) => {
    const listed = [{ handle: "ann", email: "ann@corp.example" }];
    const h = harness({ directory: listed, people: [person("ann")] });
    await h.service.syncDirectory({ strategyId: QID });
    h.state.directory = [{ handle: "other", email: "other@corp.example" }];
    await h.service.syncDirectory({ strategyId: QID });
    between(h);
    h.state.directory = listed;
    await h.service.syncDirectory({ strategyId: QID });
    return h;
  };

  it("asks for a new proof instead of resuming when another person connected the address", async () => {
    const h = await leftAndReturned((h) => {
      h.store.rows.push({
        ...rowOf(h, "ann")!,
        userId: "bob",
        status: "active",
        reason: null,
      });
    });
    expect(rowOf(h, "ann")).toMatchObject({ status: "paused", reason: "reconfirm" });
  });

  it("asks for a new proof after a long absence", async () => {
    const h = await leftAndReturned((h) => {
      const row = h.store.rows.find((r) => r.userId === "ann")!;
      row.promptedAt = new Date(0);
    });
    expect(rowOf(h, "ann")).toMatchObject({ status: "paused", reason: "reconfirm" });
  });

  it("changes nothing when the list is empty or most connected people are missing", async () => {
    const names = ["u1", "u2", "u3", "u4"];
    const everyone = names.map((n) => ({ handle: n, email: `${n}@corp.example` }));
    const h = harness({ directory: everyone, people: names.map((n) => person(n)) });
    await h.service.syncDirectory({ strategyId: QID });
    const active = () => h.store.rows.filter((r) => r.status === "active").length;
    expect(active()).toBe(4);

    for (const [directory, error] of [
      [[], "lists nobody"],
      [everyone.slice(0, 1), "3 of 4 connected people are missing"],
    ] as const) {
      h.state.directory = [...directory];
      await expect(h.service.syncDirectory({ strategyId: QID })).rejects.toThrow(error);
      expect(active()).toBe(4);
      expect((await h.settings.get(QID)).lastSync).toMatchObject({
        ok: false,
        error: expect.stringContaining(error),
      });
    }

    // Two people who really left are still paused.
    h.state.directory = everyone.slice(0, 2);
    await h.service.syncDirectory({ strategyId: QID });
    expect(active()).toBe(2);
  });

  it("asks the directory for the person before pausing somebody the list left out", async () => {
    const h = harness({
      directory: [
        { handle: "ann", email: "ann@corp.example" },
        { handle: "bob", email: "bob@corp.example" },
      ],
      people: [person("ann"), person("bob")],
    });
    await h.service.syncDirectory({ strategyId: QID });
    const directory = h.strategy.personal?.directory;
    if (!directory) throw new Error("no directory");
    const { list } = directory;
    directory.list = async (args) => {
      const page = await list(args);
      return { ...page, entries: page.entries.slice(1) };
    };
    await h.service.syncDirectory({ strategyId: QID });
    expect(rowOf(h, "ann")?.status).toBe("active");

    directory.lookup = async () => {
      throw new Error("directory unreachable");
    };
    await h.service.syncDirectory({ strategyId: QID });
    expect(rowOf(h, "ann")?.status).toBe("active");
  });

  it("changes nothing when the directory cannot be read", async () => {
    const h = harness({ directory: [{ handle: "ann", email: "ann@corp.example" }], people: [person("ann")] });
    await h.service.syncDirectory({ strategyId: QID });
    h.state.directory = "down";
    await expect(h.service.syncDirectory({ strategyId: QID })).rejects.toThrow("directory unreachable");
    expect(rowOf(h, "ann")?.status).toBe("active");
    expect((await h.settings.get(QID)).lastSync).toMatchObject({ ok: false, error: "directory unreachable" });
  });

  it("removes every suggestion when discovery is turned off", async () => {
    const h = harness({ directory: [{ handle: "a1", email: "ann@corp.example" }] });
    await h.settings.update(QID, (s) => ({ ...s, legacyValidatedAt: NOW.toISOString(), legacyImportedAt: NOW.toISOString() }));
    await h.service.syncDirectory({ strategyId: QID });
    expect(h.store.rows).toHaveLength(1);
    await h.service.updateSettings({ strategyId: QID, discovery: { mode: "off", vouch: false } });
    expect(h.store.rows).toHaveLength(0);
  });
});

describe("admin settings", () => {
  it("rejects an unknown field, a vouched email match and an account match without provider", async () => {
    const h = harness();
    await expect(
      h.service.updateSettings({ strategyId: QID, discovery: { mode: "email", directoryField: "spec.nope", vouch: false } }),
    ).rejects.toThrow("Unknown directory field");
    await expect(
      h.service.updateSettings({ strategyId: QID, discovery: { mode: "email", vouch: true } }),
    ).rejects.toThrow("Only a mapping on a sign-in account id");
    await expect(
      h.service.updateSettings({ strategyId: QID, discovery: { mode: "account", vouch: false } }),
    ).rejects.toThrow("sign-in provider");
    // A custom annotation is allowed.
    await h.service.updateSettings({
      strategyId: QID,
      discovery: { mode: "email", directoryField: "annotations.mail", vouch: false },
    });
    expect((await h.settings.get(QID)).discovery.directoryField).toBe("annotations.mail");
  });

  it("keeps the vouch of the same rule when left out, never for another rule", async () => {
    const h = harness();
    const rule = { mode: "account", providerId: "ldap", directoryField: "annotations.uid" } as const;
    await h.service.updateSettings({ strategyId: QID, discovery: { ...rule, vouch: true } });
    await h.service.updateSettings({ strategyId: QID, discovery: rule });
    expect((await h.settings.get(QID)).discovery.vouch).toBe(true);
    await h.service.updateSettings({
      strategyId: QID,
      discovery: { ...rule, directoryField: "annotations.mail" },
    });
    expect((await h.settings.get(QID)).discovery.vouch).toBe(false);
  });

  it("invites everyone who is not connected", async () => {
    const h = harness({ directory: [{ handle: "ann", email: "ann@corp.example" }], people: [person("ann"), person("bob")] });
    await h.service.syncDirectory({ strategyId: QID });
    h.inApp.length = 0;
    expect(await h.service.invite({ strategyId: QID })).toBe(1);
    expect(h.inApp.map((m) => m.userId)).toEqual(["bob"]);
  });
});

describe("your channels", () => {
  it("shows the email state so the UI can explain why nothing was found", async () => {
    const h = harness({ people: [person("ann", { emailVerified: false })] });
    const [mine] = await h.service.getMine({ userId: "ann" });
    expect(mine).toMatchObject({ strategyId: QID, status: "none", emailVerified: false, canSignIn: false });
  });

  it("still lists the other channels when the settings of one cannot be read", async () => {
    const h = harness({ unreadable: true, otherChannel: true });
    const mine = await h.service.getMine({ userId: "ann" });
    expect(mine.map((channel) => channel.strategyId)).toEqual(["other.chat"]);
  });

  it("disconnecting does not bring a saved old-style address back", async () => {
    const h = harness({ savedUserConfig: { ann: { handle: "ann.k" } } });
    await h.service.disconnect({ userId: "ann", strategyId: QID });
    expect((await h.service.contactsFor({ strategy: h.strategy, userIds: ["ann"] })).size).toBe(0);
  });
});

describe("sign-in callback", () => {
  it("rejects an unknown or reused state", async () => {
    const h = harness();
    const target = await h.service.completeSignIn({
      state: "nope",
      code: "c",
      error: null,
      errorDescription: null,
      sessionUserId: "ann",
    });
    expect(target).toStartWith("/settings/notifications/channels?identityError=");
  });

  it("rejects a callback opened by a different signed-in user", async () => {
    const h = harness();
    await h.store.createSignIn({
      signIn: {
        id: "s1",
        userId: "ann",
        strategyQualifiedId: QID,
        mode: "connect",
        codeVerifier: "v",
        nonce: "n",
        returnUrl: "/settings/notifications/channels",
        expiresAt: new Date(NOW.getTime() + 60_000),
      },
    });
    const target = await h.service.completeSignIn({
      state: "s1",
      code: "c",
      error: null,
      errorDescription: null,
      sessionUserId: "bob",
    });
    expect(new URLSearchParams(target.split("?")[1]).get("identityError")).toContain("started by a different user");
    // Single use: the state is gone.
    expect(h.store.signIns).toHaveLength(0);
  });

  it.each(["connect", "test"] as const)(
    "rejects a %s callback in a browser that is not signed in, and says what to do",
    async (mode) => {
      const h = harness();
      await h.store.createSignIn({
        signIn: {
          id: "s1",
          userId: "ann",
          strategyQualifiedId: QID,
          mode,
          codeVerifier: "v",
          nonce: "n",
          returnUrl: "/settings/notifications/channels",
          expiresAt: new Date(NOW.getTime() + 60_000),
        },
      });
      const target = await h.service.completeSignIn({
        state: "s1",
        code: "c",
        error: null,
        errorDescription: null,
        sessionUserId: undefined,
      });
      expect(target).toStartWith("/settings/notifications/channels?");
      expect(new URLSearchParams(target.split("?")[1]).get("identityError")).toMatch(/not signed in.*again/);
      expect(h.store.signIns).toHaveLength(0);
    },
  );
});

describe("proven contacts (account linking)", () => {
  it("counts only addresses the person proved by code or sign-in", async () => {
    const h = harness({
      directory: [{ handle: "ann", email: "ann@corp.example" }],
      savedUserConfig: { bob: { handle: "bob.k" } },
    });
    // bob's address came from the old settings: delivered to, never trusted.
    await h.service.ensureLegacyImported(h.strategy as never);
    expect(await h.service.provenContactsOf({ userId: "bob" })).toEqual([]);

    await h.service.startCode({ userId: "ann", requester: { name: "Ann" }, strategyId: QID, input: "@ann" });
    const { code, challengeId } = h.verification.issued[0];
    await h.service.confirmCode({ userId: "ann", strategyId: QID, challengeId, code });
    expect(await h.service.provenContactsOf({ userId: "ann" })).toEqual([
      { strategyQualifiedId: QID, contact: "ann" },
    ]);
  });

  it("isProvenByPerson: active login / code only", () => {
    expect(isProvenByPerson({ status: "active", source: "login" })).toBe(true);
    expect(isProvenByPerson({ status: "active", source: "code" })).toBe(true);
    expect(isProvenByPerson({ status: "active", source: "vouched" })).toBe(false);
    expect(isProvenByPerson({ status: "active", source: "legacy" })).toBe(false);
    expect(isProvenByPerson({ status: "active", source: "legacy-guess" })).toBe(false);
    expect(isProvenByPerson({ status: "paused", source: "code" })).toBe(false);
  });
});
