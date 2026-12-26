import { sql } from "drizzle-orm";
import { S3Client } from "bun";
import { extractErrorMessage } from "@checkstack/common";
import type { SafeDatabase } from "@checkstack/backend-api";
import {
  sha256Hex,
  type StorageService,
} from "@checkstack/storage-backend-api";
import { SCRIPT_PACKAGES_NAMESPACE } from "./blob-storage";
import type { IndexedBlob } from "./stores";

/**
 * One-time import of package archives stored BEFORE the Storage platform.
 *
 * Before it, script packages kept archives in their own blob store: Postgres
 * (`script_package_blob_data`, base64 text, owned by the removed
 * `script-packages-store-postgres` plugin) or S3 (keys
 * `script-packages/blobs/<hex integrity>`, configured by
 * `CHECKSTACK_SCRIPT_PACKAGES_S3_*`). Their index rows survive the schema
 * migration with `sha256 = NULL` and the old backend in `legacyBackend`. This
 * reads each one's bytes, stores them in the platform namespace and records
 * the SHA-256, so every package keeps working with no reinstall.
 *
 * Never destructive: the old rows and objects are left exactly where they
 * are (an operator may drop them once satisfied). A row whose bytes cannot be
 * read is reported and left for the reconcile self-heal, which re-publishes
 * the archive from the registry.
 */

/** Reads the bytes of one legacy archive, or undefined when this store lacks it. */
export type LegacyReader = (args: {
  integrity: string;
}) => Promise<Uint8Array | undefined>;

/**
 * The removed plugin's table. Its schema is `plugin_<pluginId>` with the
 * hyphens of the plugin id, so both names must be quoted in SQL.
 */
export const LEGACY_PG_SCHEMA = "plugin_script-packages-store-postgres";
const LEGACY_PG_TABLE = sql`${sql.identifier(LEGACY_PG_SCHEMA)}.${sql.identifier("script_package_blob_data")}`;

/** Legacy Postgres store: base64 `text` in the removed store plugin's table. */
export function createLegacyPostgresReader({
  db,
}: {
  db: Pick<SafeDatabase<Record<string, never>>, "execute">;
}): LegacyReader {
  return async ({ integrity }) => {
    const present = await db.execute(
      sql`select to_regclass(${`"${LEGACY_PG_SCHEMA}".script_package_blob_data`}) is not null as present`,
    );
    if (present.rows[0]?.present !== true) return;
    const result = await db.execute(
      sql`select data from ${LEGACY_PG_TABLE} where integrity = ${integrity} limit 1`,
    );
    const data = result.rows[0]?.data;
    return typeof data === "string"
      ? new Uint8Array(Buffer.from(data, "base64"))
      : undefined;
  };
}

/** The key layout of the removed S3 store: hex of the integrity under a fixed prefix. */
export function legacyS3Key({ integrity }: { integrity: string }): string {
  return `script-packages/blobs/${Buffer.from(integrity, "utf8").toString("hex")}`;
}

/**
 * Legacy S3 store, read with the same environment variables it was configured
 * by. Undefined when they are not set (nothing to import from).
 */
export function createLegacyS3Reader({
  env = process.env,
}: { env?: NodeJS.ProcessEnv } = {}): LegacyReader | undefined {
  const bucket = env.CHECKSTACK_SCRIPT_PACKAGES_S3_BUCKET;
  const accessKeyId = env.CHECKSTACK_SCRIPT_PACKAGES_S3_ACCESS_KEY_ID;
  const secretAccessKey = env.CHECKSTACK_SCRIPT_PACKAGES_S3_SECRET_ACCESS_KEY;
  if (!bucket || !accessKeyId || !secretAccessKey) return undefined;
  const client = new S3Client({
    accessKeyId,
    secretAccessKey,
    bucket,
    ...(env.CHECKSTACK_SCRIPT_PACKAGES_S3_REGION
      ? { region: env.CHECKSTACK_SCRIPT_PACKAGES_S3_REGION }
      : {}),
    ...(env.CHECKSTACK_SCRIPT_PACKAGES_S3_ENDPOINT
      ? { endpoint: env.CHECKSTACK_SCRIPT_PACKAGES_S3_ENDPOINT }
      : {}),
  });
  return async ({ integrity }) => {
    const file = client.file(legacyS3Key({ integrity }));
    if (!(await file.exists())) return;
    return new Uint8Array(await file.arrayBuffer());
  };
}

/**
 * Import the legacy archives once per cluster, and return only when they are
 * in storage: the pod that gets the lock imports, the others wait for it. A pod
 * that went on without them would find its packages missing, try to download
 * them and then run without any. Throws when an archive could not be imported,
 * so `runUpgradeStep` repeats it.
 */
export async function importLegacyBlobsOnce({
  listLegacy,
  tryLock,
  importRows,
  timeoutMs = 120_000,
  pollMs = 500,
}: {
  listLegacy(): Promise<IndexedBlob[]>;
  tryLock(): Promise<{ release(): Promise<void> } | null>;
  importRows(args: { rows: readonly IndexedBlob[] }): Promise<{ failed: number }>;
  timeoutMs?: number;
  pollMs?: number;
}): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const pending = await listLegacy();
    if (pending.length === 0) return;
    const lock = await tryLock();
    if (lock) {
      try {
        // Read again under the lock: another pod may just have finished.
        const rows = await listLegacy();
        if (rows.length > 0) {
          const { failed } = await importRows({ rows });
          if (failed > 0) throw new Error(`${failed} package archive(s) are left`);
        }
      } finally {
        await lock.release();
      }
      return;
    }
    if (Date.now() >= deadline) return;
    await new Promise((resolve) => setTimeout(resolve, pollMs));
  }
}

export interface LegacyImportResult {
  imported: number;
  /** Rows whose bytes no legacy store could provide (left for the self-heal). */
  unreadable: number;
  /** Rows whose import failed; trying again may work. */
  failed: number;
}

/**
 * Import every index row that still has no SHA-256. Idempotent and resumable:
 * a row is only marked imported after its archive is verified in storage, so a
 * crash or a failure leaves it for the next attempt.
 */
export async function importLegacyBlobs({
  rows,
  readers,
  storage,
  markImported,
  logger,
}: {
  rows: readonly IndexedBlob[];
  /** Legacy readers by the `legacyBackend` value recorded on the row. */
  readers: Readonly<Record<string, LegacyReader | undefined>>;
  storage: Pick<StorageService, "put" | "has">;
  markImported(args: {
    integrity: string;
    sha256: string;
    sizeBytes: number;
  }): Promise<void>;
  logger: { debug(message: string): void; warn(message: string): void };
}): Promise<LegacyImportResult> {
  let imported = 0;
  let unreadable = 0;
  let failed = 0;
  for (const row of rows) {
    try {
      const reader = row.legacyBackend ? readers[row.legacyBackend] : undefined;
      const bytes = reader
        ? await reader({ integrity: row.integrity })
        : undefined;
      if (!bytes) {
        unreadable += 1;
        logger.warn(
          `Script package ${row.name}@${row.version}: its archive is not in the old "${row.legacyBackend ?? "unknown"}" store; reinstall republishes it.`,
        );
        continue;
      }
      const sha256 = sha256Hex({ bytes });
      await storage.put({
        namespace: SCRIPT_PACKAGES_NAMESPACE,
        sha256,
        size: bytes.byteLength,
        contentType: "application/gzip",
        body: bytes,
      });
      if (
        !(await storage.has({ namespace: SCRIPT_PACKAGES_NAMESPACE, sha256 }))
      ) {
        throw new Error(
          "the archive is not readable from storage after it was stored",
        );
      }
      await markImported({
        integrity: row.integrity,
        sha256,
        sizeBytes: bytes.byteLength,
      });
      imported += 1;
    } catch (error) {
      failed += 1;
      logger.warn(
        `Script package ${row.name}@${row.version}: importing its archive failed (${extractErrorMessage(error)}).`,
      );
    }
  }
  if (imported > 0) {
    logger.debug(
      `Imported ${imported} package archive(s) into the Storage platform.`,
    );
  }
  return { imported, unreadable, failed };
}
