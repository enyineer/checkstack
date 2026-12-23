---
title: "Storage platform"
description: "The platform blob storage contract: namespaces, size classes, the streamed content-addressed StorageService, adapters, moves, clean-up and the guards that keep big files out of Postgres."
---

Checkstack keeps feature files (script package archives, speech models, engine binaries, offline bundles) in one place: the storage platform. A feature asks for a **namespace**, stores objects by the **SHA-256 of their bytes**, and never knows which adapter holds them. An administrator picks the adapter per **size class** in **Settings > Platform > Storage**; the platform streams every byte, verifies it while writing, moves objects between adapters and cleans up what no feature references.

Four packages make the platform, and each adapter is a plugin of its own:

| Package | Role |
| --- | --- |
| `@checkstack/storage-common` | Access rules, shared types and limits, schemas, the RPC contract and the settings page descriptor. |
| `@checkstack/storage-backend-api` | The contract other backends import: `StorageService`, `StorageAdapter`, the adapter extension point, errors and stream helpers. |
| `@checkstack/storage-backend` | The service, the object index, moves, clean-up, pod visibility and the router. |
| `@checkstack/storage-frontend` | The Storage settings page and the adapter setup page. |
| `@checkstack/storage-postgres-backend` | Adapter: small files in Postgres (25 MB per object, never large files). |
| `@checkstack/storage-local-backend` | Adapter: a local folder or shared mount. |
| `@checkstack/storage-s3-backend` | Adapter: S3-compatible object storage. |

Storage is a **platform** plugin: feature plugins depend on `storage-backend-api`, never the other way round (see the [dependency linter](/checkstack/developer-guide/tooling/dependency-linter/)).

## Size classes

| Class | For | Adapters that may hold it |
| --- | --- | --- |
| `small` | Kilobytes to a few megabytes: package archives, cached documents. | Postgres, local folder, S3 |
| `large` | Tens of megabytes to gigabytes: speech models, engine binaries, offline bundles. | Local folder, S3 |

Each class has **one active adapter** (stored in Postgres, shared by every instance). Small files default to the Postgres adapter so a fresh install works with no setup. Large files have **no default**: until an administrator chooses an adapter, a feature that needs large storage gets a clear state ("No large-file storage is configured") instead of a failure it cannot explain.

> [!IMPORTANT]
> The Postgres adapter declares `sizeClasses: ["small"]` and a hard 25 MB cap per object. A `large` namespace can never resolve to it: the class selection reports it unusable and `put` refuses. A repository test (`scripts/storage-guards.test.ts`) fails if any adapter that cannot hold large files claims the class.

## Use storage from a feature

Depend on the service, declare your namespace in `init`, then store and read by SHA-256. The service you receive is bound to YOUR plugin (the platform registers it as a service factory), so the namespace you register belongs to you: it must be your plugin id or start with `<pluginId>-` (`script-packages`, `voice-speech`), a duplicate or a foreign id throws naming both plugins, and your namespaces leave when your plugin is uninstalled. The id is persisted by the object index and by every adapter's files and keys, so it is verified, never rewritten.

```ts
import { createBackendPlugin, coreServices } from "@checkstack/backend-api";
import {
  storageServiceRef,
  StorageNotConfiguredError,
  bytesToStream,
  sha256Hex,
} from "@checkstack/storage-backend-api";

export default createBackendPlugin({
  metadata: pluginMetadata,
  register(env) {
    env.registerInit({
      deps: { logger: coreServices.logger, storage: storageServiceRef },
      init: async ({ storage, logger }) => {
        storage.registerNamespace({
          id: "speech-models", // this plugin's id is "speech", so "speech-" is its namespace
          label: "Speech models",
          sizeClass: "large",
          description: "Speech recognition models.",
          // Every SHA-256 the feature still uses, from its OWN durable tables.
          // `signal` aborts when the clean-up gives up on the run.
          listReferenced: async ({ signal }) =>
            (await listModelRows({ signal })).map((row) => row.sha256),
        });

        const state = await storage.getNamespaceState({ namespace: "speech-models" });
        if (state.state === "unconfigured") {
          logger.info(state.message); // "No large-file storage is configured. ..."
          return;
        }

        // Stream a download straight into storage: nothing is buffered whole.
        await storage.put({
          namespace: "speech-models",
          sha256: pinnedSha256,
          size: pinnedSize,
          contentType: "application/octet-stream",
          body: response.body, // ReadableStream<Uint8Array>
        });
      },
    });
  },
});
```

The platform hashes the bytes while writing. If the size or SHA-256 differs from what you declared, `put` rejects with `StorageIntegrityError` and **nothing is kept** (the temp file is removed, the multipart upload is aborted). Storing an object that already exists is a no-op.

## The service contract

```ts
export interface StorageService {
  /** Bound to the calling plugin: the namespace is its own, and leaves with it. */
  registerNamespace(definition: StorageNamespaceDefinition): void;
  getNamespaceState(args: { namespace: string }): Promise<NamespaceState>;
  put(args: {
    namespace: string;
    sha256: string;
    size: number;
    contentType?: string;
    body: ReadableStream<Uint8Array> | Uint8Array;
  }): Promise<StoredObject>;
  get(args: {
    namespace: string;
    sha256: string;
    range?: { start: number; endInclusive?: number };
  }): Promise<(StorageReadResult & { adapterId: string }) | undefined>;
  getBytes(args: { namespace: string; sha256: string; maxBytes: number }): Promise<Uint8Array | undefined>;
  head(args: { namespace: string; sha256: string }): Promise<StoredObject | undefined>;
  has(args: { namespace: string; sha256: string }): Promise<boolean>;
  delete(args: { namespace: string; sha256: string }): Promise<void>;
  list(args: { namespace: string; cursor?: string; limit?: number }): Promise<{ items: StoredObject[]; nextCursor?: string }>;
}

export interface StorageNamespaceDefinition {
  id: string; // lower-case letters, digits, hyphens. PERSISTED, never rename.
  sizeClass: "small" | "large";
  description: Text; // a plain string or a message reference
  listReferenced?: (args: { signal: AbortSignal; namespace: string }) => Promise<Iterable<string>> | AsyncIterable<string>;
  gcGraceMs?: number; // default 24 hours
}
```

Rules to keep in mind:

- `get` returns a **stream**. Use `getBytes({ maxBytes })` only for small objects: it fails with `StorageObjectTooLargeError` past `maxBytes` instead of reading it.
- Errors have a stable `code`: `not-configured`, `integrity`, `too-large`, `unknown-namespace`, `adapter-unavailable`, `not-found`.
- A namespace is **code, not state**: every pod registers the same definitions in `init`. What it stores lives in the object index (a Postgres table), so every pod answers the same.

## How objects are tracked

The `storage_object` table records `(namespace, sha256, size, contentType, adapterId, createdAt)`. The adapter holds the bytes; the index says **which adapter**. That is what makes adapter changes safe: choosing a new adapter changes where NEW objects go, and old objects stay readable where they are until you move them.

## Move between adapters

`storage.startMove({ sizeClass })` moves every object of the class that is not on the class's chosen adapter onto it, as a queue job (`storage-move`) that runs on exactly one pod:

1. Claim the class (one move at a time, across all pods).
2. For each object: stream it from its current adapter, **verifying the SHA-256 on the way out**, write it to the target (which verifies again), confirm by `head`, flip the index row with a compare-and-set on the old adapter, then delete the old copy.
3. Progress (`moved`, `bytesMoved`, `total`) is a row in Postgres, so any pod serves the same progress. A running move refreshes a heartbeat; a move whose heartbeat stops (its pod died) is resumed by a one-minute job on whichever pod notices first. The work set is re-derived from the index, so a resumed or repeated move copies nothing twice.

A failure (a missing source object, a mismatch) marks the move `error` with the reason and leaves every object where it was: the old copy is removed only after a verified copy and an index flip.

## Clean-up (garbage collection)

A namespace that provides `listReferenced` is cleaned daily (and on demand with `storage.runGc`): objects that the feature no longer references **and** that are older than the grace period (24 hours by default) are deleted. It is safe by construction:

- if `listReferenced` throws (or its `signal` aborts the run), nothing is deleted;
- a namespace with no `listReferenced` is never cleaned;
- an unreferenced object younger than the grace period stays (a feature may store an object a moment before it records the reference);
- an advisory lock per namespace keeps two pods from cleaning it at once.

## Write an adapter

Of the storage packages, an adapter depends on the two contract packages **only**: `@checkstack/storage-backend-api` for the interface and, when it needs a shared type or limit, `@checkstack/storage-common`. It is a `RegistryDefinition`: `label`, `description`, `requirements`, `pros` and `cons` are `Text`, and `config` is the adapter's settings as a `Versioned` (version 1 until the shape changes; saved settings are read through its migration chain). Build it with `defineStorageAdapter`, the only way to produce a registrable adapter.

```ts
import { z } from "zod";
import { coreServices, createBackendPlugin } from "@checkstack/backend-api";
import { Versioned, configString, secret } from "@checkstack/common";
import {
  Sha256Accumulator,
  defineStorageAdapter,
  storageAdapterExtensionPoint,
  type StorageBackend,
} from "@checkstack/storage-backend-api";

const configSchema = z.object({
  bucket: configString({}).min(3).describe("Bucket name"),
  accessKey: secret({}).describe("Access key"), // encrypted at rest, never returned
});

async function connectMyStore({ config }: { config: z.infer<typeof configSchema> }): Promise<StorageBackend> {
  const client = await openClient(config); // connect may be async
  return {
    async put({ namespace, sha256, size, body }) {
      const accumulator = new Sha256Accumulator({ sha256, size });
      // Write to a temporary location while feeding every chunk to the accumulator,
      // then BEFORE making the object visible:
      accumulator.assertMatches(); // throws StorageIntegrityError on a mismatch
    },
    // get, head, delete, list ...
    close: () => client.destroy(), // optional: release what the connection holds
  } as StorageBackend;
}

export default createBackendPlugin({
  metadata: pluginMetadata,
  register(env) {
    env.registerInit({
      deps: { logger: coreServices.logger },
      init: async () => {
        env.getExtensionPoint(storageAdapterExtensionPoint).register(
          defineStorageAdapter({
            // Your local id. `<pluginId>.<id>` is PERSISTED on every stored object and in the saved settings.
            id: "my-store",
            label: "My store",
            icon: "Cloud",
            description: "What it is, in a sentence.",
            sizeClasses: ["small", "large"],
            capabilities: {
              maxObjectBytes: null,
              supportsMultipart: true,
              sharedAcrossPods: "yes",
              defaultFor: [], // the size classes it is the platform default for
            },
            requirements: ["A bucket and an access key"],
            pros: ["..."],
            cons: ["..."],
            config: new Versioned({ version: 1, schema: configSchema }),
            connect: ({ config }) => connectMyStore({ config }),
          }),
        );
      },
    });
  },
});
```

The registry enforces, naming the contributing plugin:

- the adapter id is qualified with the contributing plugin's id (`storage-s3.s3`); an id in another plugin's namespace is rejected, and so is a duplicate;
- `capabilities.defaultFor` names the size classes the adapter is the platform default for until an administrator chooses another (the Postgres adapter declares `["small"]`). The platform picks a default by that declaration, never by an adapter id; a second adapter declaring the same class is rejected, and so is a class the adapter cannot hold;
- an uninstalled plugin's adapter leaves, and the platform closes and forgets the connection it holds for it.

The `StorageBackend` contract:

```ts
export interface StorageBackend {
  put(args: { namespace: string; sha256: string; size: number; contentType: string; body: ReadableStream<Uint8Array> }): Promise<void>;
  get(args: { namespace: string; sha256: string; range?: StorageByteRange }): Promise<StorageReadResult | undefined>;
  head(args: { namespace: string; sha256: string }): Promise<StorageObjectStat | undefined>;
  delete(args: { namespace: string; sha256: string }): Promise<void>;
  list(args: { namespace: string; cursor?: string; limit?: number }): Promise<{ items: StorageListEntry[]; nextCursor?: string }>;
  markers?: { write(args: { podId: string }): Promise<void>; list(): Promise<{ podId: string; writtenAt: Date }[]>; remove(args: { podId: string }): Promise<void> };
  close?(): Promise<void> | void; // release the connection (settings changed, plugin uninstalled)
}
```

An adapter MUST:

- **verify while writing** (hash, compare size and SHA-256 before the object is visible, discard on a mismatch);
- **stream**: never hold a whole object in memory (S3 holds one 16 MiB part, the local folder one chunk);
- make `put` idempotent and `delete` of a missing object succeed;
- declare honest `sizeClasses` and `maxObjectBytes`;
- connect and nothing more (`connect` may return a promise). The platform reads the saved settings on **every operation** and keeps a connection only while they are unchanged, so a change made on any pod replaces the connection on every pod's next operation; the replaced connection gets `close()`. The pooled connection is pod-local bookkeeping about live sockets, never a source of truth;
- implement `close()` when the connection holds anything to release, and let operations that already started finish;
- for a shared folder (`sharedAcrossPods: "verify"`), provide `markers` so the platform can tell whether every instance sees the same files.

Settings written with `secret()` are stored encrypted by the config service and can also be `${{ secrets.NAME }}` references to the Secrets platform.

## Shipped adapters

| Adapter | Classes | Per object | Shared across instances | Notes |
| --- | --- | --- | --- | --- |
| `storage-postgres.postgres` | small | 25 MB | yes | `bytea` rows in the plugin's own table. Declares `defaultFor: ["small"]`. |
| `storage-local.local` | small, large | no limit | verified | Temp file + atomic rename, two shard levels (`<ns>/<ab>/<cd>/<sha>`), per-instance markers. |
| `storage-s3.s3` | small, large | no limit | yes | Own SigV4 over `fetch`: multipart upload (16 MiB parts) that is **aborted** when the SHA-256 does not match, ranged reads, custom CA, path-style or virtual-hosted. |

## Pod visibility of a shared folder

Every instance writes a marker into the shared folder every 30 seconds and reports which peers' markers it can see (a row per pod and adapter in Postgres). The Storage page shows a warning naming the instances that cannot see a running peer. A pod that leaves removes its own marker and report.

## Access and scale

Persisted adapter ids changed from `postgres`, `local` and `s3` to the qualified ids above. The `storage` migration `0001_qualify_adapter_ids` rewrites the plugin's own tables (the object index, an in-flight move, pod reports). The saved settings (the class selection and the `adapter.<id>` rows) live in the platform config table, which a plugin migration cannot reach, so the plugin renames them when it starts, once every adapter plugin has registered (`migrateLegacyIds`). Both steps are idempotent and safe on every pod at once, so existing objects and settings keep resolving. The migration is checked on a populated database by `scripts/qualified-adapter-ids-migration.it.test.ts`.

Storage is cluster-wide infrastructure: every procedure is **global** (no team scoping, no per-object grants). `storage.storage.read` shows adapters, status and usage; `storage.storage.manage` changes them. Every piece of state lives in Postgres (the object index, the move progress, the clean-up result, pod reports, the adapter settings), so any pod answers the same. Adapters and namespaces are code, registered identically on every pod.

## Tests and guards

- `StorageService` is tested over in-memory adapters (integrity, idempotence, lost objects, per-object caps, large class without adapter).
- Moves, clean-up and visibility are tested with in-memory stores, including a crashed move resumed by exactly one pod.
- A 700 MB stream generated on the fly is written through the local adapter, and a 300 MB stream through the S3 adapter against MinIO, asserting bounded memory.
- `scripts/storage-guards.test.ts` fails when code outside the Postgres adapter writes blobs to Postgres (large objects, `bytea`, base64 text), when a package defines its own blob store, when an adapter depends on anything but the contract packages, or when an adapter that cannot hold large files claims the large class. Each guard is proven against a deliberately broken fixture.
