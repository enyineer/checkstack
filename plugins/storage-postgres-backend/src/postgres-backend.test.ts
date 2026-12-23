import { describe, expect, it } from "bun:test";
import type { SafeDatabase } from "@checkstack/backend-api";
import {
  StorageObjectTooLargeError,
  bytesToStream,
} from "@checkstack/storage-backend-api";
import { STORAGE_POSTGRES_MAX_OBJECT_BYTES } from "@checkstack/storage-common";
import { createPostgresBackend } from "./postgres-backend";

describe("postgres storage backend (cap, no database)", () => {
  it("refuses an object above 25 MB before reading a single byte or touching the database", async () => {
    // A db that explodes on any use proves the cap is enforced up front.
    const db = new Proxy(
      {},
      {
        get() {
          throw new Error("the database must not be touched");
        },
      },
    ) as unknown as SafeDatabase<never>;
    const backend = createPostgresBackend({ db });
    let pulled = false;
    const body = new ReadableStream<Uint8Array>({
      pull() {
        pulled = true;
      },
    });
    await expect(
      backend.put({
        namespace: "models",
        sha256: "a".repeat(64),
        size: STORAGE_POSTGRES_MAX_OBJECT_BYTES + 1,
        contentType: "application/octet-stream",
        body,
      }),
    ).rejects.toBeInstanceOf(StorageObjectTooLargeError);
    expect(pulled).toBe(false);
    void bytesToStream;
  });
});
