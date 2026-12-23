import { describe, expect, test } from "bun:test";
import type { IndexedBlob } from "./stores";
import { sha256Hex } from "@checkstack/storage-backend-api";
import { importLegacyBlobs, importLegacyBlobsOnce, legacyS3Key } from "./legacy-blob-import";

const row = (integrity: string, legacyBackend: string): IndexedBlob => ({
  integrity,
  name: `pkg-${integrity}`,
  version: "1.0.0",
  sha256: null,
  legacyBackend,
  sizeBytes: 3,
});

function harness() {
  const stored = new Map<string, Uint8Array>();
  const marked: { integrity: string; sha256: string; sizeBytes: number }[] = [];
  const warnings: string[] = [];
  return {
    stored,
    marked,
    warnings,
    deps: {
      storage: {
        put: async ({ sha256, body }: { sha256: string; body: unknown }) => {
          stored.set(sha256, body as Uint8Array);
          return {} as never;
        },
        has: async ({ sha256 }: { sha256: string }) => stored.has(sha256),
      },
      markImported: async (args: {
        integrity: string;
        sha256: string;
        sizeBytes: number;
      }) => {
        marked.push(args);
      },
      logger: { debug() {}, warn: (m: string) => void warnings.push(m) },
    },
  };
}

describe("legacy archive import", () => {
  test("moves archives of both old stores into storage and records their SHA-256", async () => {
    const h = harness();
    const pg = new Uint8Array([1, 2, 3]);
    const s3 = new Uint8Array([7, 8, 9]);
    const result = await importLegacyBlobs({
      rows: [row("sri-pg", "postgres"), row("sri-s3", "s3")],
      readers: {
        postgres: async ({ integrity }) =>
          integrity === "sri-pg" ? pg : undefined,
        s3: async ({ integrity }) => (integrity === "sri-s3" ? s3 : undefined),
      },
      storage: h.deps.storage,
      markImported: h.deps.markImported,
      logger: h.deps.logger,
    });
    expect(result).toEqual({ imported: 2, unreadable: 0, failed: 0 });
    expect(h.marked.map((m) => m.sha256).toSorted()).toEqual(
      [sha256Hex({ bytes: pg }), sha256Hex({ bytes: s3 })].toSorted(),
    );
    expect(h.stored.size).toBe(2);
  });

  test("leaves a row alone (for the reinstall self-heal) when its old store lacks the bytes", async () => {
    const h = harness();
    const result = await importLegacyBlobs({
      rows: [row("sri-gone", "s3")],
      readers: { s3: async () => undefined },
      storage: h.deps.storage,
      markImported: h.deps.markImported,
      logger: h.deps.logger,
    });
    expect(result).toEqual({ imported: 0, unreadable: 1, failed: 0 });
    expect(h.marked).toEqual([]);
    expect(h.warnings[0]).toContain("reinstall republishes");
  });

  test("an old store that is not configured (no reader) is reported, not fatal", async () => {
    const h = harness();
    const result = await importLegacyBlobs({
      rows: [row("sri-1", "s3")],
      readers: { postgres: async () => new Uint8Array([1]) },
      storage: h.deps.storage,
      markImported: h.deps.markImported,
      logger: h.deps.logger,
    });
    expect(result.unreadable).toBe(1);
  });

  test("does not mark a row imported when storing it fails", async () => {
    const h = harness();
    const result = await importLegacyBlobs({
      rows: [row("sri-1", "postgres")],
      readers: { postgres: async () => new Uint8Array([1]) },
      storage: {
        put: async () => {
          throw new Error("no large-file storage");
        },
        has: async () => false,
      },
      markImported: h.deps.markImported,
      logger: h.deps.logger,
    });
    expect(result).toEqual({ imported: 0, unreadable: 0, failed: 1 });
    expect(h.marked).toEqual([]);
  });

  test("keeps the key layout of the removed S3 store", () => {
    expect(legacyS3Key({ integrity: "sha512-AbC+/=" })).toBe(
      `script-packages/blobs/${Buffer.from("sha512-AbC+/=").toString("hex")}`,
    );
  });
});

describe("importLegacyBlobsOnce", () => {
  test("pods that start together import once, and none goes on before the archives are there", async () => {
    let rows = [row("sri-a", "postgres")];
    let locked = false;
    let imports = 0;
    const seen: number[] = [];
    const pod = async () => {
      await importLegacyBlobsOnce({
        listLegacy: async () => rows,
        tryLock: async () => {
          if (locked) return null;
          locked = true;
          return {
            release: async () => {
              locked = false;
            },
          };
        },
        importRows: async () => {
          imports += 1;
          await Bun.sleep(20);
          rows = [];
          return { failed: 0 };
        },
        pollMs: 2,
      });
      seen.push(rows.length);
    };
    await Promise.all([pod(), pod(), pod()]);
    expect(imports).toBe(1);
    expect(seen).toEqual([0, 0, 0]);
  });

  test("an instance without old archives never takes the lock", async () => {
    await importLegacyBlobsOnce({
      listLegacy: async () => [],
      tryLock: () => Promise.reject(new Error("took the lock")),
      importRows: async () => ({ failed: 0 }),
    });
  });

  test("asks for another attempt when an archive could not be stored", async () => {
    let released = false;
    const run = importLegacyBlobsOnce({
      listLegacy: async () => [row("sri-a", "postgres")],
      tryLock: async () => ({
        release: async () => {
          released = true;
        },
      }),
      importRows: async () => ({ failed: 1 }),
    });
    await expect(run).rejects.toThrow("1 package archive(s) are left");
    expect(released).toBe(true);
  });
});
