import { createHash, randomUUID } from "node:crypto";
import {
  mkdir,
  open,
  readdir,
  rename,
  rm,
  stat,
  utimes,
  writeFile,
} from "node:fs/promises";
import path from "node:path";
import {
  Sha256Accumulator,
  type StorageBackend,
} from "@checkstack/storage-backend-api";

const SHA256 = /^[0-9a-f]{64}$/;
const NAMESPACE = /^[a-z][a-z0-9-]{0,62}$/;
const POD_ID = /^[A-Za-z0-9._-]{1,200}$/;
const TEMP_DIR = ".tmp";
const POD_DIR = ".pods";

function assertSafe({
  namespace,
  sha256,
}: {
  namespace: string;
  sha256?: string;
}) {
  if (!NAMESPACE.test(namespace))
    throw new Error(`Invalid storage namespace "${namespace}".`);
  if (sha256 !== undefined && !SHA256.test(sha256))
    throw new Error("Invalid SHA-256.");
}

/** `<root>/<namespace>/<ab>/<cd>/<sha256>`: two shard levels keep folders small. */
export function objectPath({
  root,
  namespace,
  sha256,
}: {
  root: string;
  namespace: string;
  sha256: string;
}): string {
  assertSafe({ namespace, sha256 });
  return path.join(
    root,
    namespace,
    sha256.slice(0, 2),
    sha256.slice(2, 4),
    sha256,
  );
}

/** The entries of a folder in name order (an absent folder lists as empty). */
async function readSorted({ dir }: { dir: string }): Promise<string[]> {
  const names = await readdir(dir).catch(() => [] as string[]);
  return names.toSorted();
}

const isMissing = (error: unknown) =>
  typeof error === "object" &&
  error !== null &&
  "code" in error &&
  error.code === "ENOENT";

/**
 * Objects as files in a folder. Writes go to a temp file inside the same
 * folder, are hashed while written, and only an intact file is renamed onto its
 * final name (rename is atomic on one filesystem), so a reader never sees a
 * partial or wrong object. Bytes stream; memory use is one chunk.
 */
export function createLocalBackend({ root }: { root: string }): StorageBackend {
  return {
    async put({ namespace, sha256, size, body }) {
      const final = objectPath({ root, namespace, sha256 });
      if (
        await stat(final).then(
          (info) => info.size === size,
          () => false,
        )
      ) {
        await body.cancel().catch(() => {});
        return;
      }
      await mkdir(path.dirname(final), { recursive: true });
      await mkdir(path.join(root, TEMP_DIR), { recursive: true });
      const temp = path.join(root, TEMP_DIR, `${randomUUID()}.part`);
      const accumulator = new Sha256Accumulator({ sha256, size });
      const handle = await open(temp, "wx");
      try {
        const reader = body.getReader();
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          accumulator.update({ chunk: value });
          // A write may take only part of the chunk (a nearly full disk).
          for (let offset = 0; offset < value.byteLength; ) {
            const { bytesWritten } = await handle.write(value, offset);
            offset += bytesWritten;
          }
        }
        accumulator.assertMatches();
        await handle.sync();
        const written = await handle.stat();
        if (written.size !== size) {
          throw new Error(
            `Only ${written.size} of ${size} bytes reached the storage folder.`,
          );
        }
        await handle.close();
        await rename(temp, final);
      } catch (error) {
        await handle.close().catch(() => {});
        await rm(temp, { force: true });
        throw error;
      }
    },

    async get({ namespace, sha256, range }) {
      const file = objectPath({ root, namespace, sha256 });
      const info = await stat(file).catch((error: unknown) => {
        if (isMissing(error)) return;
        throw error;
      });
      if (!info) return;
      const start = range?.start ?? 0;
      const endExclusive =
        range?.endInclusive === undefined
          ? info.size
          : Math.min(range.endInclusive + 1, info.size);
      const slice = Bun.file(file).slice(start, endExclusive);
      return { stream: slice.stream(), size: info.size };
    },

    async head({ namespace, sha256 }) {
      const info = await stat(objectPath({ root, namespace, sha256 })).catch(
        (error: unknown) => {
          if (isMissing(error)) return;
          throw error;
        },
      );
      return info ? { size: info.size } : undefined;
    },

    async delete({ namespace, sha256 }) {
      await rm(objectPath({ root, namespace, sha256 }), { force: true });
    },

    async list({ namespace, cursor, limit = 1000 }) {
      assertSafe({ namespace });
      const base = path.join(root, namespace);
      const items: { sha256: string; size: number }[] = [];
      for (const first of await readSorted({ dir: base })) {
        if (cursor && first < cursor.slice(0, 2)) continue;
        for (const second of await readSorted({
          dir: path.join(base, first),
        })) {
          if (
            cursor &&
            first === cursor.slice(0, 2) &&
            second < cursor.slice(2, 4)
          )
            continue;
          for (const name of await readSorted({
            dir: path.join(base, first, second),
          })) {
            if (!SHA256.test(name) || (cursor && name <= cursor)) continue;
            const info = await stat(path.join(base, first, second, name)).catch(
              () => {},
            );
            if (!info) continue;
            items.push({ sha256: name, size: info.size });
            if (items.length >= limit) {
              return { items, nextCursor: name };
            }
          }
        }
      }
      return { items };
    },

    markers: {
      async write({ podId }) {
        if (!POD_ID.test(podId)) throw new Error("Invalid pod id.");
        const dir = path.join(root, POD_DIR);
        await mkdir(dir, { recursive: true });
        const file = path.join(dir, podId);
        await writeFile(file, new Date().toISOString());
        const now = new Date();
        await utimes(file, now, now);
      },
      async list() {
        const dir = path.join(root, POD_DIR);
        const names = await readdir(dir).catch(() => [] as string[]);
        const out: { podId: string; writtenAt: Date }[] = [];
        for (const podId of names) {
          const info = await stat(path.join(dir, podId)).catch(() => {});
          if (info) out.push({ podId, writtenAt: info.mtime });
        }
        return out;
      },
      async remove({ podId }) {
        if (!POD_ID.test(podId)) return;
        await rm(path.join(root, POD_DIR, podId), { force: true });
      },
    },
  };
}

/** SHA-256 of a file by streaming it (for tests and tooling). */
export async function hashFile({ file }: { file: string }): Promise<string> {
  const hash = createHash("sha256");
  const reader = Bun.file(file).stream().getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    hash.update(value);
  }
  return hash.digest("hex");
}
