import { z } from "zod";
import { visitConfigSecrets, type ConfigService } from "@checkstack/backend-api";
import { qualifyId, Versioned } from "@checkstack/common";
import {
  Sha256Accumulator,
  bytesToStream,
  defineStorageAdapter,
  streamToBytes,
  type RegisteredStorageAdapter,
  type StorageBackend,
  type StoredObject,
} from "@checkstack/storage-backend-api";
import type { AdapterSecretResolver } from "../adapter-secrets";
import type { ObjectIndex } from "../object-index";

const rowKey = ({ namespace, sha256 }: { namespace: string; sha256: string }) =>
  `${namespace}/${sha256}`;

/** An in-memory ObjectIndex with the same semantics as the Postgres one. */
export function createMemoryObjectIndex(): ObjectIndex & {
  rows: Map<string, StoredObject>;
} {
  const rows = new Map<string, StoredObject>();
  return {
    rows,
    async get(args) {
      return rows.get(rowKey(args));
    },
    async insert({ object }) {
      const existing = rows.get(rowKey(object));
      if (existing) return existing;
      const createdAt = new Date();
      const row = { ...object, createdAt, lastUsedAt: createdAt };
      rows.set(rowKey(object), row);
      return row;
    },
    async touch(args) {
      const row = rows.get(rowKey(args));
      if (!row) return;
      const touched = { ...row, lastUsedAt: new Date() };
      rows.set(rowKey(args), touched);
      return touched;
    },
    async removeUnused({ namespace, sha256, usedBefore, deleteBytes }) {
      const row = rows.get(rowKey({ namespace, sha256 }));
      if (!row || row.lastUsedAt.getTime() > usedBefore.getTime()) return false;
      await deleteBytes(row);
      rows.delete(rowKey({ namespace, sha256 }));
      return true;
    },
    async repoint({ namespace, sha256, adapterId }) {
      const row = rows.get(rowKey({ namespace, sha256 }));
      if (row) rows.set(rowKey({ namespace, sha256 }), { ...row, adapterId });
    },
    async moveRow({ namespace, sha256, from, to }) {
      const row = rows.get(rowKey({ namespace, sha256 }));
      if (!row || row.adapterId !== from) return false;
      rows.set(rowKey({ namespace, sha256 }), { ...row, adapterId: to });
      return true;
    },
    async remove(args) {
      rows.delete(rowKey(args));
    },
    async list({ namespace, limit }) {
      const items = [...rows.values()]
        .filter((row) => row.namespace === namespace)
        .toSorted((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
        .slice(0, limit);
      return { items };
    },
    async listNotOnAdapter({ namespaces, adapterId, limit, after }) {
      return [...rows.values()]
        .filter(
          (row) =>
            namespaces.includes(row.namespace) &&
            row.adapterId !== adapterId &&
            (!after || rowKey(row) > rowKey(after)),
        )
        .toSorted((a, b) => (rowKey(a) < rowKey(b) ? -1 : 1))
        .slice(0, limit);
    },
    async countNotOnAdapter({ namespaces, adapterId }) {
      const matching = [...rows.values()].filter(
        (row) =>
          namespaces.includes(row.namespace) && row.adapterId !== adapterId,
      );
      return {
        objects: matching.length,
        bytes: matching.reduce((s, r) => s + r.size, 0),
      };
    },
    async page({ namespace, limit, afterSha256 }) {
      return [...rows.values()]
        .filter(
          (row) =>
            row.namespace === namespace &&
            (!afterSha256 || row.sha256 > afterSha256),
        )
        .toSorted((a, b) => a.sha256.localeCompare(b.sha256))
        .slice(0, limit);
    },
    async usage() {
      const out = new Map<
        string,
        { namespace: string; adapterId: string; objects: number; bytes: number }
      >();
      for (const row of rows.values()) {
        const k = `${row.namespace}|${row.adapterId}`;
        const entry = out.get(k) ?? {
          namespace: row.namespace,
          adapterId: row.adapterId,
          objects: 0,
          bytes: 0,
        };
        entry.objects += 1;
        entry.bytes += row.size;
        out.set(k, entry);
      }
      return [...out.values()];
    },
  };
}

/** Replaces `${{ secrets.NAME }}` in secret fields with the given values. */
export function memorySecrets(
  values: Record<string, string>,
): AdapterSecretResolver {
  return {
    resolveBySchema: async ({ value, schema }) => ({
      resolved: (await visitConfigSecrets({
        schema,
        data: value,
        visit: async ({ value: text }) =>
          text.replaceAll(/\$\{\{ secrets\.(\w+) \}\}/g, (_, name: string) => {
            const secret = values[name];
            if (secret === undefined) throw new Error(`Secret not found: ${name}`);
            return secret;
          }),
      })) as typeof value,
      warnings: [],
    }),
  };
}

/** A Map-backed ConfigService (no versioning or encryption: tests only). */
export function createMemoryConfig(): ConfigService & {
  data: Map<string, unknown>;
} {
  const data = new Map<string, unknown>();
  return {
    data,
    async set({ id, data: value }) {
      data.set(id, value);
    },
    async get({ id }) {
      return data.get(id) as never;
    },
    async getRedacted({ id }) {
      return data.get(id) as never;
    },
    async getMany({ entries }) {
      return new Map(
        entries.flatMap(({ id }) => (data.has(id) ? [[id, data.get(id)] as const] : [])),
      ) as never;
    },
    async delete({ id }) {
      data.delete(id);
    },
    async list() {
      return [...data.keys()];
    },
  };
}

export interface MemoryStore {
  objects: Map<string, Uint8Array>;
  backend: StorageBackend;
}

/** An in-memory StorageBackend that verifies on put like a real adapter must. */
export function createMemoryStore(): MemoryStore {
  const objects = new Map<string, Uint8Array>();
  const backend: StorageBackend = {
    async put({ namespace, sha256, size, body }) {
      const acc = new Sha256Accumulator({ sha256, size });
      const chunks: Uint8Array[] = [];
      const reader = body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        acc.update({ chunk: value });
        chunks.push(value);
      }
      acc.assertMatches();
      objects.set(rowKey({ namespace, sha256 }), Buffer.concat(chunks));
    },
    async get({ namespace, sha256 }) {
      const bytes = objects.get(rowKey({ namespace, sha256 }));
      return bytes
        ? { stream: bytesToStream({ bytes }), size: bytes.byteLength }
        : undefined;
    },
    async head({ namespace, sha256 }) {
      const bytes = objects.get(rowKey({ namespace, sha256 }));
      return bytes ? { size: bytes.byteLength } : undefined;
    },
    async delete(args) {
      objects.delete(rowKey(args));
    },
    async list({ namespace }) {
      const items = [...objects.entries()]
        .filter(([k]) => k.startsWith(`${namespace}/`))
        .map(([k, v]) => ({
          sha256: k.split("/")[1] ?? "",
          size: v.byteLength,
        }));
      return { items };
    },
  };
  return { objects, backend };
}

/** The plugin id the in-memory test adapters are contributed by. */
export const MEMORY_ADAPTER_PLUGIN_ID = "test-adapters";

/** The qualified id of the in-memory adapter built with `id` (`test-adapters.<id>`). */
export const memoryAdapterId = ({ id }: { id: string }): string =>
  qualifyId({ pluginId: MEMORY_ADAPTER_PLUGIN_ID, localId: id });

/**
 * Wrap a memory store as a registered adapter. `id` is the LOCAL id; the
 * adapter's registered id is `memoryAdapterId({ id })`.
 */
export function createMemoryAdapter({
  id,
  store = createMemoryStore(),
  sizeClasses = ["small", "large"],
  maxObjectBytes = null,
  sharedAcrossPods = "yes",
  defaultFor = [],
  connectCalls,
  settings,
}: {
  id: string;
  /** The adapter's settings schema (default: one plain `label`). */
  settings?: z.ZodObject<z.ZodRawShape>;
  store?: MemoryStore;
  sizeClasses?: readonly ("small" | "large")[];
  maxObjectBytes?: number | null;
  sharedAcrossPods?: "yes" | "verify" | "no";
  defaultFor?: readonly ("small" | "large")[];
  /** Counts `connect` calls (the pool reuses a connection while the settings are unchanged). */
  connectCalls?: { count: number };
}): { adapter: RegisteredStorageAdapter; store: MemoryStore } {
  const adapter = defineStorageAdapter({
    id: memoryAdapterId({ id }),
    label: `Memory ${id}`,
    description: "In-memory test adapter",
    sizeClasses,
    capabilities: {
      maxObjectBytes,
      supportsMultipart: false,
      sharedAcrossPods,
      defaultFor: [...defaultFor],
    },
    requirements: [],
    pros: [],
    cons: [],
    config: new Versioned({
      version: 1,
      schema: settings ?? z.object({ label: z.string().default("x") }),
    }),
    connect: async () => {
      if (connectCalls) connectCalls.count += 1;
      return store.backend;
    },
  });
  return { adapter, store };
}

export async function drain({
  stream,
}: {
  stream: ReadableStream<Uint8Array>;
}) {
  return streamToBytes({ stream, maxBytes: 1024 * 1024 * 64 });
}
