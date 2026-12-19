/**
 * The Postgres adapter against a real database (the IT lane, `CHECKSTACK_IT=1`):
 * `bytea` round-trips, verified writes, the hard cap and a second pod reading
 * what the first wrote. Runs in a throwaway, migration-fresh schema.
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import path from "node:path";
import {
  isIntegrationEnabled,
  withTestDb,
  type TestDb,
} from "@checkstack/test-utils-backend";
import {
  StorageIntegrityError,
  StorageObjectTooLargeError,
  bytesToStream,
  sha256Hex,
  streamToBytes,
} from "@checkstack/storage-backend-api";
import { createPostgresBackend } from "./postgres-backend";
import * as schema from "./schema";

describe.skipIf(!isIntegrationEnabled())(
  "postgres storage backend (real Postgres)",
  () => {
    let testDb: TestDb<typeof schema>;
    beforeAll(async () => {
      testDb = await withTestDb({
        schema,
        migrationsFolder: path.resolve(import.meta.dir, "..", "drizzle"),
      });
    });
    afterAll(async () => {
      await testDb.dispose();
    });

    const object = (size: number) => {
      const bytes = new Uint8Array(size);
      for (let i = 0; i < size; i += 1) bytes[i] = (i * 31) % 251;
      return { bytes, sha256: sha256Hex({ bytes }), size };
    };

    it("stores binary bytes exactly and reads them back, also from a second pod", async () => {
      const data = object(2 * 1024 * 1024 + 7);
      const podA = createPostgresBackend({ db: testDb.db });
      await podA.put({
        namespace: "things",
        sha256: data.sha256,
        size: data.size,
        contentType: "application/zip",
        body: bytesToStream({ bytes: data.bytes }),
      });
      const podB = createPostgresBackend({ db: testDb.openPool().db });
      const read = await podB.get({ namespace: "things", sha256: data.sha256 });
      const back = await streamToBytes({
        stream: read!.stream,
        maxBytes: data.size,
      });
      expect(sha256Hex({ bytes: back })).toBe(data.sha256);
      expect(
        await podB.head({ namespace: "things", sha256: data.sha256 }),
      ).toEqual({
        size: data.size,
        contentType: "application/zip",
      });
    });

    it("stores no row when the SHA-256 is wrong", async () => {
      const data = object(1000);
      const backend = createPostgresBackend({ db: testDb.db });
      await expect(
        backend.put({
          namespace: "things",
          sha256: "b".repeat(64),
          size: data.size,
          contentType: "x/y",
          body: bytesToStream({ bytes: data.bytes }),
        }),
      ).rejects.toBeInstanceOf(StorageIntegrityError);
      expect(
        await backend.head({ namespace: "things", sha256: "b".repeat(64) }),
      ).toBeUndefined();
    });

    it("enforces a hard cap per object", async () => {
      const backend = createPostgresBackend({
        db: testDb.db,
        maxObjectBytes: 100,
      });
      const data = object(101);
      await expect(
        backend.put({
          namespace: "things",
          sha256: data.sha256,
          size: data.size,
          contentType: "x/y",
          body: bytesToStream({ bytes: data.bytes }),
        }),
      ).rejects.toBeInstanceOf(StorageObjectTooLargeError);
    });

    it("pages, ranges and deletes", async () => {
      const backend = createPostgresBackend({ db: testDb.db });
      const items = [object(10), object(20), object(30)];
      for (const data of items) {
        await backend.put({
          namespace: "paged",
          sha256: data.sha256,
          size: data.size,
          contentType: "x/y",
          body: bytesToStream({ bytes: data.bytes }),
        });
      }
      const first = await backend.list({ namespace: "paged", limit: 2 });
      expect(first.items).toHaveLength(2);
      const second = await backend.list({
        namespace: "paged",
        limit: 2,
        cursor: first.nextCursor!,
      });
      expect(second.items).toHaveLength(1);
      const target = items[1]!;
      const part = await backend.get({
        namespace: "paged",
        sha256: target.sha256,
        range: { start: 1, endInclusive: 3 },
      });
      expect(
        (await streamToBytes({ stream: part!.stream, maxBytes: 10 }))
          .byteLength,
      ).toBe(3);
      await backend.delete({ namespace: "paged", sha256: target.sha256 });
      expect(
        await backend.head({ namespace: "paged", sha256: target.sha256 }),
      ).toBeUndefined();
    });
  },
);
