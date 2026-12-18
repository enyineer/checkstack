import { DecryptionError, encrypt } from "@checkstack/backend-api/host";
import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { Versioned, secret } from "@checkstack/backend-api";
import { z } from "zod";
import { createDatabaseConfigReader } from "./config-reader";

const KEY = "a".repeat(64);
const OTHER_KEY = "b".repeat(64);
const settings = new Versioned({
  version: 1,
  schema: z.object({
    proxyUrl: secret().optional(),
    name: z.string().default("x"),
    nested: z.object({ token: secret().optional() }),
  }),
});

function fakePool({
  rows,
}: {
  rows: Array<{ plugin_id: string; config_id: string; data: unknown }>;
}) {
  return {
    query: async (text: string, params: string[] = []) => {
      if (text.includes("SELECT config_id")) {
        return {
          rows: rows
            .filter((row) => row.plugin_id === params[0])
            .map((row) => ({ config_id: row.config_id })),
        };
      }
      return {
        rows: rows
          .filter(
            (row) => row.plugin_id === params[0] && row.config_id === params[1],
          )
          .map((row) => ({ data: row.data })),
      };
    },
  } as never;
}

let previousKey: string | undefined;
beforeEach(() => {
  previousKey = process.env.ENCRYPTION_MASTER_KEY;
  process.env.ENCRYPTION_MASTER_KEY = KEY;
});
afterEach(() => {
  if (previousKey === undefined) delete process.env.ENCRYPTION_MASTER_KEY;
  else process.env.ENCRYPTION_MASTER_KEY = previousKey;
});

describe("createDatabaseConfigReader (the app's settings, read-only)", () => {
  it("reads a stored row like the app: current version, secrets decrypted, validated", async () => {
    const reader = createDatabaseConfigReader({
      pool: fakePool({
        rows: [
          {
            plugin_id: "outbound-proxy",
            config_id: "settings",
            data: {
              version: 1,
              pluginId: "outbound-proxy",
              data: {
                proxyUrl: encrypt("http://user:pw@proxy:3128"),
                nested: { token: encrypt("t0k") },
              },
            },
          },
        ],
      }),
      pluginId: "outbound-proxy",
    });
    expect(await reader.get({ id: "settings", config: settings })).toEqual({
      proxyUrl: "http://user:pw@proxy:3128",
      name: "x",
      nested: { token: "t0k" },
    });
  });

  it("a row that was never saved reads as undefined, and ids are listed per plugin", async () => {
    const reader = createDatabaseConfigReader({
      pool: fakePool({
        rows: [
          { plugin_id: "p", config_id: "a", data: {} },
          { plugin_id: "q", config_id: "b", data: {} },
        ],
      }),
      pluginId: "p",
    });
    expect(
      await reader.get({ id: "missing", config: settings }),
    ).toBeUndefined();
    expect(await reader.list()).toEqual(["a"]);
  });

  it("a wrong ENCRYPTION_MASTER_KEY fails closed with a message that names the key", async () => {
    const stored = encrypt("secret-value");
    process.env.ENCRYPTION_MASTER_KEY = OTHER_KEY;
    const reader = createDatabaseConfigReader({
      pool: fakePool({
        rows: [
          {
            plugin_id: "p",
            config_id: "settings",
            data: { version: 1, pluginId: "p", data: { proxyUrl: stored } },
          },
        ],
      }),
      pluginId: "p",
    });
    await expect(
      reader.get({ id: "settings", config: settings }),
    ).rejects.toThrow(DecryptionError);
    await expect(
      reader.get({ id: "settings", config: settings }),
    ).rejects.toThrow(/ENCRYPTION_MASTER_KEY/);
  });

  it("never writes the platform's settings", async () => {
    const reader = createDatabaseConfigReader({
      pool: fakePool({ rows: [] }),
      pluginId: "p",
    });
    expect(() =>
      reader.set({
        id: "settings",
        config: settings,
        data: { name: "x", nested: {} },
      }),
    ).toThrow(/never writes/);
    expect(() => reader.delete({ id: "settings" })).toThrow(/never writes/);
  });
});
