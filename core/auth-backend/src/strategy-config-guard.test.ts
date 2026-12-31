import { describe, expect, it, mock } from "bun:test";
import { call } from "@orpc/server";
import { z } from "zod";
import { configString, secret, Versioned } from "@checkstack/common";
import { createMockRpcContext } from "@checkstack/test-utils-backend";
import { createAuthRouter } from "./router";
import {
  fixturePasswordStrategy,
  fixtureRegistry,
  fixtureStrategy,
} from "./test-strategies";

/** Who may change an external sign-in method, and where its secrets may go. */
const user = (accessRules: string[]) =>
  ({ type: "user", id: "u1", accessRules, roles: [] }) as never;
const admin = user(["*"]);
const delegate = user(["auth.strategies.manage"]);

const directorySchema = z.object({
  url: configString({ "x-destination": true }).default("ldaps://ldap.example.com"),
  bindPassword: secret().optional(),
  defaultRole: configString({}).optional(),
  tlsOptions: z.object({ ca: secret().optional() }).optional(),
});
const stored = {
  url: "ldaps://ldap.corp.test",
  bindPassword: "stored-password",
  defaultRole: "viewer",
};

function setup({
  unreadable = false,
  saved = stored,
}: { unreadable?: boolean; saved?: z.infer<typeof directorySchema> } = {}) {
  const testConnection = mock(async () => ({ ok: true, message: "Bound." }));
  const set = mock(async () => {});
  const router = createAuthRouter(
    { select: () => ({ from: () => Promise.resolve([]) }) } as never,
    fixtureRegistry({
      strategies: [
        fixturePasswordStrategy(),
        fixtureStrategy({
          id: "directory",
          config: new Versioned({ version: 1, schema: directorySchema }) as never,
          testConnection,
        }),
      ],
    }),
    async () => {},
    {
      get: async ({ id }: { id: string }) => {
        if (id !== "directory") return undefined;
        if (unreadable) throw new Error("Failed to decrypt secret config field");
        return saved;
      },
      getRedacted: async () => ({}),
      set,
      delete: async () => {},
      list: async () => [],
    } as never,
    { getAccessRules: () => [] },
    () => undefined,
  );
  const as = (caller: never) => ({ context: createMockRpcContext({ user: caller }) });
  /** Ids whose own configuration was written (the switch lives beside it). */
  const savedConfigs = () =>
    (set.mock.calls as unknown as Array<[{ id: string }]>)
      .map(([args]) => args.id)
      .filter((id) => id === "directory" || id === "credential");
  return { router, as, testConnection, savedConfigs, set };
}

describe("updateStrategy by caller", () => {
  it.each([
    ["a role for everybody", { ...stored, bindPassword: "", defaultRole: "admin" }],
    ["another server", { ...stored, url: "ldaps://mine.test", bindPassword: "typed" }],
    ["another password", { ...stored, bindPassword: "typed" }],
  ])("refuses a delegated sign-in manager who sets %s", async (_what, config) => {
    const { router, as, savedConfigs } = setup();
    await expect(
      call(router.updateStrategy, { id: "directory", enabled: true, config }, as(delegate)),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(savedConfigs()).toEqual([]);
  });

  it("lets a delegate switch the method on with the settings as they are", async () => {
    const { router, as } = setup();
    const { bindPassword: _hidden, ...shown } = stored;
    for (const config of [undefined, shown, { ...shown, bindPassword: "" }]) {
      expect(
        await call(router.updateStrategy, { id: "directory", enabled: true, config }, as(delegate)),
      ).toEqual({ success: true });
    }
  });

  it("lets a delegate configure the password method", async () => {
    const { router, as, savedConfigs } = setup();
    await call(
      router.updateStrategy,
      { id: "credential", enabled: true, config: { enabled: true } },
      as(delegate),
    );
    expect(savedConfigs()).toEqual(["credential"]);
  });

  it("lets an administrator change the settings", async () => {
    const { router, as, savedConfigs } = setup();
    await call(
      router.updateStrategy,
      { id: "directory", enabled: true, config: { ...stored, bindPassword: "", defaultRole: "admin" } },
      as(admin),
    );
    expect(savedConfigs()).toEqual(["directory"]);
  });
});

describe("stored settings that cannot be read", () => {
  const config = { url: "ldaps://new.corp.test", bindPassword: "typed" };

  it("are replaced as a whole by an administrator, without the old secret", async () => {
    const { router, as, set } = setup({ unreadable: true });
    await call(router.updateStrategy, { id: "directory", enabled: true, config }, as(admin));
    expect(set).toHaveBeenCalledWith(
      expect.objectContaining({ id: "directory", data: config, complete: true }),
    );
  });

  it("are not replaced by a delegate", async () => {
    const { router, as, savedConfigs } = setup({ unreadable: true });
    await expect(
      call(router.updateStrategy, { id: "directory", enabled: true, config }, as(delegate)),
    ).rejects.toThrow("Only an administrator");
    expect(savedConfigs()).toEqual([]);
  });

  it("does not replace settings that can be read as a whole", async () => {
    const { router, as, set } = setup();
    await call(
      router.updateStrategy,
      { id: "directory", enabled: true, config: { ...stored, bindPassword: "" } },
      as(admin),
    );
    expect(set).toHaveBeenCalledWith(expect.objectContaining({ id: "directory", complete: false }));
  });
});

describe("a stored secret and another server", () => {
  const elsewhere = { url: "ldap://127.0.0.1:1389" };

  it.each([
    ["an administrator", admin],
    ["a delegate", delegate],
  ])("is never sent there by a test %s runs", async (_who, caller) => {
    const { router, as, testConnection } = setup();
    await expect(
      call(router.testStrategy, { id: "directory", config: elsewhere }, as(caller)),
    ).rejects.toThrow(/Re-enter bindPassword when changing url/);
    expect(testConnection).not.toHaveBeenCalled();
  });

  it("is not saved for it either", async () => {
    const { router, as, savedConfigs } = setup();
    await expect(
      call(router.updateStrategy, { id: "directory", enabled: true, config: elsewhere }, as(admin)),
    ).rejects.toThrow(/Re-enter bindPassword when changing url/);
    expect(savedConfigs()).toEqual([]);
  });

  it("a password entered again is used for the new server", async () => {
    const { router, as, testConnection } = setup();
    const result = await call(
      router.testStrategy,
      { id: "directory", config: { ...elsewhere, bindPassword: "typed" } },
      as(admin),
    );
    expect(result.ok).toBe(true);
    expect(testConnection).toHaveBeenCalledWith({
      config: { ...elsewhere, bindPassword: "typed" },
    });
  });

  describe("with the same values entered again", () => {
    const withCa = { ...stored, tlsOptions: { ca: "certificate" } };
    const moved = { ...withCa, ...elsewhere };

    it("is tested and saved for the new server", async () => {
      const { router, as, testConnection, savedConfigs } = setup({ saved: withCa });
      await call(router.testStrategy, { id: "directory", config: moved }, as(admin));
      expect(testConnection).toHaveBeenCalledWith({ config: moved });
      await call(
        router.updateStrategy,
        { id: "directory", enabled: true, config: moved },
        as(admin),
      );
      expect(savedConfigs()).toEqual(["directory"]);
    });

    it("still asks for a nested secret that was left blank", async () => {
      const { router, as, testConnection } = setup({ saved: withCa });
      await expect(
        call(
          router.testStrategy,
          { id: "directory", config: { ...moved, tlsOptions: { ca: "" } } },
          as(admin),
        ),
      ).rejects.toThrow(/Re-enter ca when changing url/);
      expect(testConnection).not.toHaveBeenCalled();
    });
  });

  it("an unchanged reference to a platform secret counts as kept", async () => {
    const saved = { ...stored, bindPassword: "${{ secrets.LDAP }}" };
    const { router, as, savedConfigs } = setup({ saved });
    const config = { ...saved, ...elsewhere };
    await expect(
      call(router.testStrategy, { id: "directory", config }, as(admin)),
    ).rejects.toThrow(/Re-enter bindPassword when changing url/);
    await expect(
      call(router.updateStrategy, { id: "directory", enabled: true, config }, as(admin)),
    ).rejects.toThrow(/Re-enter bindPassword when changing url/);
    expect(savedConfigs()).toEqual([]);
  });

  it("a stored password that is blank does not hold up a new server", async () => {
    const { router, as, testConnection } = setup({ saved: { ...stored, bindPassword: "" } });
    await call(router.testStrategy, { id: "directory", config: elsewhere }, as(admin));
    expect(testConnection).toHaveBeenCalledTimes(1);
  });

  it("the stored password is still used for the stored server", async () => {
    const { router, as, testConnection } = setup();
    await call(
      router.testStrategy,
      { id: "directory", config: { url: stored.url, defaultRole: "viewer" } },
      as(admin),
    );
    expect(testConnection).toHaveBeenCalledWith({ config: stored });
  });
});
