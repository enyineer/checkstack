/**
 * Test support for plugins that use the storage platform: the REAL storage
 * service (object index in Postgres, streaming service, adapter registry and
 * settings) over a small folder adapter on a temporary directory.
 *
 * Only the byte store is this adapter, because the first-party local adapter is
 * a plugin, and one plugin's backend must not depend on another's (dependency
 * direction). Import it from `@checkstack/storage-backend/testing` in tests.
 */
import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rename,
  rm,
  stat,
  unlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { type ConfigService, type SafeDatabase } from "@checkstack/backend-api";
import { Versioned } from "@checkstack/common";
import {
  Sha256Accumulator,
  bytesToStream,
  defineStorageAdapter,
  type StorageBackend,
  type StorageService,
} from "@checkstack/storage-backend-api";
import { z } from "zod";
import { createHeadlessStorageService } from "./headless";
import type * as schema from "./schema";

/** The storage platform's migrations folder, for `withTestDb({ migrationsFolder })`. */
export const storageMigrationsFolder = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "drizzle",
);

/** The id of the test folder adapter (qualified like every adapter id). */
export const TEST_FOLDER_ADAPTER_ID = "storage-test.folder";

const SHA256_NAME = /^[0-9a-f]{64}$/;

function fileOf({
  root,
  namespace,
  sha256,
}: {
  root: string;
  namespace: string;
  sha256: string;
}): string {
  return path.join(root, namespace, sha256);
}

function folderBackend({ root }: { root: string }): StorageBackend {
  return {
    async put({ namespace, sha256, size, body }) {
      const accumulator = new Sha256Accumulator({ sha256, size });
      const chunks: Uint8Array[] = [];
      const reader = body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        accumulator.update({ chunk: value });
        chunks.push(value);
      }
      accumulator.assertMatches();
      const final = fileOf({ root, namespace, sha256 });
      await mkdir(path.dirname(final), { recursive: true });
      const temp = `${final}.${crypto.randomUUID()}.tmp`;
      await writeFile(temp, Buffer.concat(chunks));
      await rename(temp, final);
    },
    async get({ namespace, sha256 }) {
      let bytes: Buffer;
      try {
        bytes = await readFile(fileOf({ root, namespace, sha256 }));
      } catch {
        return;
      }
      return { stream: bytesToStream({ bytes }), size: bytes.byteLength };
    },
    async head({ namespace, sha256 }) {
      try {
        const info = await stat(fileOf({ root, namespace, sha256 }));
        return { size: info.size };
      } catch {
        return;
      }
    },
    async delete({ namespace, sha256 }) {
      await unlink(fileOf({ root, namespace, sha256 })).catch(() => {});
    },
    async list({ namespace }) {
      const names = await readdir(path.join(root, namespace)).catch(
        () => [] as string[],
      );
      const items = await Promise.all(
        names
          .filter((name) => SHA256_NAME.test(name))
          .map(async (sha256) => {
            const info = await stat(fileOf({ root, namespace, sha256 }));
            return { sha256, size: info.size };
          }),
      );
      return { items };
    },
  };
}

/** A folder adapter on the real storage contract: objects are files, hash-verified and renamed into place. */
export function createTestFolderAdapter() {
  return defineStorageAdapter({
    id: TEST_FOLDER_ADAPTER_ID,
    label: "Folder (tests)",
    description: "Stores files in a folder, on the real storage contract.",
    sizeClasses: ["small", "large"],
    capabilities: {
      maxObjectBytes: null,
      supportsMultipart: false,
      sharedAcrossPods: "yes",
      defaultFor: [],
    },
    requirements: [],
    pros: [],
    cons: [],
    config: new Versioned({
      version: 1,
      schema: z.object({ directory: z.string().max(500) }),
    }),
    connect: async ({ config }) => folderBackend({ root: config.directory }),
  });
}

/**
 * The real storage service on `db` (migrated with `storageMigrationsFolder`),
 * with both size classes on a fresh temporary folder. `dispose` closes it and
 * removes the folder; the caller disposes its own database.
 */
export async function createTestFolderStorage({
  db,
  owner,
}: {
  db: SafeDatabase<typeof schema>;
  owner: { pluginId: string };
}): Promise<{
  storage: StorageService;
  directory: string;
  dispose: () => Promise<void>;
}> {
  const directory = await mkdtemp(path.join(tmpdir(), "storage-test-"));
  const rows = new Map<string, unknown>([
    [
      "selection",
      { small: TEST_FOLDER_ADAPTER_ID, large: TEST_FOLDER_ADAPTER_ID },
    ],
    [`adapter.${TEST_FOLDER_ADAPTER_ID}`, { directory }],
  ]);
  const config: ConfigService = {
    async get({ id }) {
      return rows.get(id) as never;
    },
    async getRedacted({ id }) {
      return rows.get(id) as never;
    },
    async getMany({ entries }) {
      return new Map(
        entries.flatMap(({ id }) => (rows.has(id) ? [[id, rows.get(id)] as const] : [])),
      ) as never;
    },
    async set({ id, data }) {
      rows.set(id, data);
    },
    async delete({ id }) {
      rows.delete(id);
    },
    async list() {
      return [...rows.keys()];
    },
  };
  const headless = createHeadlessStorageService({
    db,
    config,
    secrets: {
      // The folder adapter has no secret settings.
      resolveBySchema: async ({ value }) => ({ resolved: value, warnings: [] }),
    },
    adapters: [createTestFolderAdapter()],
    owner,
  });
  return {
    storage: headless.storage,
    directory,
    async dispose() {
      await headless.close();
      await rm(directory, { recursive: true, force: true });
    },
  };
}
