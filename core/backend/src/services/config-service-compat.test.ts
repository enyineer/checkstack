import { encrypt } from "@checkstack/backend-api/host";
import { beforeAll, describe, expect, it } from "bun:test";
import { z } from "zod";
import { type SafeDatabase } from "@checkstack/backend-api";
import {
  Versioned,
  migrationChain,
  secret,
  type Logger,
} from "@checkstack/common";
import { ConfigServiceImpl } from "./config-service";

const logger: Logger = {
  info: () => {},
  error: () => {},
  warn: () => {},
  debug: () => {},
};

/** A db whose select chain resolves to one stored row. */
function dbWithRow(row: { data: unknown } | undefined, writes: unknown[] = []) {
  const chain = {
    from() {
      return this;
    },
    where() {
      return this;
    },
    limit() {
      return Promise.resolve(row ? [row] : []);
    },
  };
  const insertChain = {
    values(value: unknown) {
      writes.push(value);
      return this;
    },
    onConflictDoUpdate() {
      return Promise.resolve();
    },
  };
  return { select: () => chain, insert: () => insertChain } as unknown as SafeDatabase<
    Record<string, unknown>
  >;
}

describe("stored rows written before the unified secret() / object-signature forms", () => {
  beforeAll(() => {
    process.env.ENCRYPTION_MASTER_KEY =
      "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
  });

  it("decrypts an in-place encrypted secret written by the old configSecret form", async () => {
    const row = {
      data: {
        version: 1,
        pluginId: "p1",
        data: { host: "h", token: encrypt("old-token") },
      },
    };
    const service = new ConfigServiceImpl("p1", dbWithRow(row), logger);
    const result = await service.get({
      id: "legacy",
      config: new Versioned({
        version: 1,
        schema: z.object({ host: z.string(), token: secret() }),
      }),
    });
    expect(result).toEqual({ host: "h", token: "old-token" });
  });

  it("migrates an older stored version through the Versioned chain", async () => {
    const row = {
      data: { version: 1, pluginId: "p1", data: { url: "https://x" } },
    };
    const writes: unknown[] = [];
    const service = new ConfigServiceImpl("p1", dbWithRow(row, writes), logger);
    const result = await service.get({
      id: "migrating",
      config: new Versioned({
        version: 2,
        schema: z.object({ baseUrl: z.string() }),
        migrations: migrationChain<{ url: string }>().step({
          fromVersion: 1,
          toVersion: 2,
          description: "rename url",
          migrate: (old) => ({ baseUrl: old.url }),
        }),
      }),
    });
    expect(result).toEqual({ baseUrl: "https://x" });
    // A pod of the previous release still reads the row during an upgrade.
    expect(writes).toEqual([]);
  });

  it("getRedacted drops secret keys from an old row", async () => {
    const row = {
      data: {
        version: 1,
        pluginId: "p1",
        data: { host: "h", token: encrypt("old-token") },
      },
    };
    const service = new ConfigServiceImpl("p1", dbWithRow(row), logger);
    const result = await service.getRedacted({
      id: "legacy",
      config: new Versioned({
        version: 1,
        schema: z.object({ host: z.string(), token: secret() }),
      }),
    });
    expect(result).toEqual({ host: "h" });
  });
});
