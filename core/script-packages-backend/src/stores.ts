import { eq, desc, isNull, sql } from "drizzle-orm";
import type { SafeDatabase } from "@checkstack/backend-api";
import type {
  AuditAdvisory,
  AuditState,
  ManifestEntry,
  PackageSpec,
  RegistryConfig,
  SatelliteSyncState,
  SizeCapConfig,
} from "@checkstack/script-packages-common";
import {
  DEFAULT_BLOCK_BYTES,
  DEFAULT_WARN_BYTES,
} from "@checkstack/script-packages-common";
import {
  scriptPackages,
  scriptPackageRegistryConfig,
  scriptPackageSizeCap,
  scriptPackageBlob,
  scriptPackageLockfileHistory,
  scriptPackageSatelliteState,
  scriptPackageAuditAdvisory,
  scriptPackageAuditState,
  type StoredScopedRegistry,
} from "./schema";

const SINGLETON = "singleton";

// ─── Allowlist store ───────────────────────────────────────────────────────

type AllowlistSchema = { scriptPackages: typeof scriptPackages };

export function createPackageStore(db: SafeDatabase<AllowlistSchema>) {
  return {
    async list(): Promise<PackageSpec[]> {
      const rows = await db.select().from(scriptPackages);
      return rows
        .map((r) => ({
          name: r.name,
          version: r.version,
          enabled: r.enabled,
          addedBy: r.addedBy,
          addedAt: r.addedAt,
          updatedAt: r.updatedAt,
        }))
        .toSorted((a, b) => a.name.localeCompare(b.name));
    },
    async upsert(input: {
      name: string;
      version: string;
      addedBy?: string | null;
    }): Promise<PackageSpec> {
      const now = new Date();
      await db
        .insert(scriptPackages)
        .values({
          name: input.name,
          version: input.version,
          addedBy: input.addedBy ?? null,
          enabled: true,
        })
        .onConflictDoUpdate({
          target: scriptPackages.name,
          set: { version: input.version, updatedAt: now },
        });
      const [row] = await db
        .select()
        .from(scriptPackages)
        .where(eq(scriptPackages.name, input.name))
        .limit(1);
      return {
        name: row!.name,
        version: row!.version,
        enabled: row!.enabled,
        addedBy: row!.addedBy,
        addedAt: row!.addedAt,
        updatedAt: row!.updatedAt,
      };
    },
    async remove(name: string): Promise<void> {
      await db.delete(scriptPackages).where(eq(scriptPackages.name, name));
    },
    async setEnabled(input: {
      name: string;
      enabled: boolean;
    }): Promise<PackageSpec> {
      await db
        .update(scriptPackages)
        .set({ enabled: input.enabled, updatedAt: new Date() })
        .where(eq(scriptPackages.name, input.name));
      const [row] = await db
        .select()
        .from(scriptPackages)
        .where(eq(scriptPackages.name, input.name))
        .limit(1);
      return {
        name: row!.name,
        version: row!.version,
        enabled: row!.enabled,
        addedBy: row!.addedBy,
        addedAt: row!.addedAt,
        updatedAt: row!.updatedAt,
      };
    },
  };
}

// ─── Registry config store ───────────────────────────────────────────────

type RegistrySchema = {
  scriptPackageRegistryConfig: typeof scriptPackageRegistryConfig;
};

export function createRegistryConfigStore(db: SafeDatabase<RegistrySchema>) {
  return {
    /** DTO view (no token); use `authSecretRef()` for the secret ref. */
    async get(): Promise<RegistryConfig> {
      const [row] = await db
        .select()
        .from(scriptPackageRegistryConfig)
        .where(eq(scriptPackageRegistryConfig.id, SINGLETON))
        .limit(1);
      if (!row) {
        return {
          registryUrl: "https://registry.npmjs.org/",
          scopedRegistries: [],
          hasAuthToken: false,
          ignoreScripts: true,
        };
      }
      return {
        registryUrl: row.registryUrl,
        scopedRegistries: row.scopedRegistries.map(
          ({ scope, registryUrl, authSecretRef }) => ({
            scope,
            registryUrl,
            hasAuthToken: Boolean(authSecretRef),
          }),
        ),
        hasAuthToken: Boolean(row.authSecretRef),
        ignoreScripts: row.ignoreScripts,
        updatedAt: row.updatedAt,
      };
    },
    async authSecretRef(): Promise<string | null> {
      const [row] = await db
        .select({ ref: scriptPackageRegistryConfig.authSecretRef })
        .from(scriptPackageRegistryConfig)
        .where(eq(scriptPackageRegistryConfig.id, SINGLETON))
        .limit(1);
      return row?.ref ?? null;
    },
    /** The scoped registries with the secret refs of their tokens. */
    async scopedRegistries(): Promise<StoredScopedRegistry[]> {
      const [row] = await db
        .select({ scoped: scriptPackageRegistryConfig.scopedRegistries })
        .from(scriptPackageRegistryConfig)
        .where(eq(scriptPackageRegistryConfig.id, SINGLETON))
        .limit(1);
      return row?.scoped ?? [];
    },
    async set(input: {
      /** An omitted field keeps its stored value (the column default at first). */
      registryUrl?: string;
      scopedRegistries?: StoredScopedRegistry[];
      ignoreScripts?: boolean;
      /** Pass to set; undefined leaves untouched; null clears. */
      authSecretRef?: string | null;
    }): Promise<void> {
      const set: Record<string, unknown> = {
        registryUrl: input.registryUrl,
        scopedRegistries: input.scopedRegistries,
        ignoreScripts: input.ignoreScripts,
        updatedAt: new Date(),
      };
      if (input.authSecretRef !== undefined) {
        set.authSecretRef = input.authSecretRef;
      }
      await db
        .insert(scriptPackageRegistryConfig)
        .values({ id: SINGLETON, ...set })
        .onConflictDoUpdate({
          target: scriptPackageRegistryConfig.id,
          set,
        });
    },
  };
}

// ─── Size-cap store ────────────────────────────────────────────────────────

type SizeCapSchema = { scriptPackageSizeCap: typeof scriptPackageSizeCap };

export function createSizeCapStore(db: SafeDatabase<SizeCapSchema>) {
  return {
    async get(): Promise<SizeCapConfig> {
      const [row] = await db
        .select()
        .from(scriptPackageSizeCap)
        .where(eq(scriptPackageSizeCap.id, SINGLETON))
        .limit(1);
      return {
        warnBytes: row?.warnBytes ?? DEFAULT_WARN_BYTES,
        blockBytes: row?.blockBytes ?? DEFAULT_BLOCK_BYTES,
      };
    },
    async set(cap: Partial<SizeCapConfig>): Promise<void> {
      const set = {
        warnBytes: cap.warnBytes,
        blockBytes: cap.blockBytes,
        updatedAt: new Date(),
      };
      await db
        .insert(scriptPackageSizeCap)
        .values({ id: SINGLETON, ...set })
        .onConflictDoUpdate({ target: scriptPackageSizeCap.id, set });
    },
  };
}

// ─── Blob index store ──────────────────────────────────────────────────────

type BlobIndexSchema = { scriptPackageBlob: typeof scriptPackageBlob };

/** One archive the installer published (integrity -> platform-storage sha256). */
export interface IndexedBlob {
  integrity: string;
  name: string;
  version: string;
  /** Null for a pre-Storage row whose bytes have not been imported yet. */
  sha256: string | null;
  legacyBackend: string | null;
  sizeBytes: number;
}

export function createBlobIndexStore(db: SafeDatabase<BlobIndexSchema>) {
  return {
    /** Record (or re-point) the archive published for `integrity`. */
    async record(input: {
      integrity: string;
      name: string;
      version: string;
      sha256: string;
      sizeBytes: number;
    }): Promise<void> {
      await db
        .insert(scriptPackageBlob)
        .values({ ...input, legacyBackend: null })
        .onConflictDoUpdate({
          target: scriptPackageBlob.integrity,
          set: {
            sha256: input.sha256,
            sizeBytes: input.sizeBytes,
            legacyBackend: null,
          },
        });
    },
    /** The platform-storage SHA-256 of the archive for `integrity`, if imported. */
    async sha256For(integrity: string): Promise<string | undefined> {
      const [row] = await db
        .select({ sha256: scriptPackageBlob.sha256 })
        .from(scriptPackageBlob)
        .where(eq(scriptPackageBlob.integrity, integrity))
        .limit(1);
      return row?.sha256 ?? undefined;
    },
    /** Every indexed archive. */
    async list(): Promise<IndexedBlob[]> {
      return db
        .select({
          integrity: scriptPackageBlob.integrity,
          name: scriptPackageBlob.name,
          version: scriptPackageBlob.version,
          sha256: scriptPackageBlob.sha256,
          legacyBackend: scriptPackageBlob.legacyBackend,
          sizeBytes: scriptPackageBlob.sizeBytes,
        })
        .from(scriptPackageBlob);
    },
    /** Pre-Storage rows still waiting to be imported into the platform. */
    async listLegacy(): Promise<IndexedBlob[]> {
      return db
        .select({
          integrity: scriptPackageBlob.integrity,
          name: scriptPackageBlob.name,
          version: scriptPackageBlob.version,
          sha256: scriptPackageBlob.sha256,
          legacyBackend: scriptPackageBlob.legacyBackend,
          sizeBytes: scriptPackageBlob.sizeBytes,
        })
        .from(scriptPackageBlob)
        .where(isNull(scriptPackageBlob.sha256));
    },
    /** Mark a legacy row imported: its bytes are now in the platform under `sha256`. */
    async markImported(input: {
      integrity: string;
      sha256: string;
      sizeBytes: number;
    }): Promise<void> {
      await db
        .update(scriptPackageBlob)
        .set({
          sha256: input.sha256,
          sizeBytes: input.sizeBytes,
          legacyBackend: null,
        })
        .where(eq(scriptPackageBlob.integrity, input.integrity));
    },
    /** Remove the index row (its archive was deleted from storage). */
    async remove(integrity: string): Promise<void> {
      await db
        .delete(scriptPackageBlob)
        .where(eq(scriptPackageBlob.integrity, integrity));
    },
  };
}

// ─── Lockfile history store ──────────────────────────────────────────────────

type LockfileHistorySchema = {
  scriptPackageLockfileHistory: typeof scriptPackageLockfileHistory;
};

export function createLockfileHistoryStore(
  db: SafeDatabase<LockfileHistorySchema>,
) {
  return {
    /** Record a successful install's manifest (idempotent on hash). */
    async record(input: {
      lockfileHash: string;
      manifest: ManifestEntry[];
    }): Promise<void> {
      await db
        .insert(scriptPackageLockfileHistory)
        .values({
          lockfileHash: input.lockfileHash,
          manifest: input.manifest,
          recordedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: scriptPackageLockfileHistory.lockfileHash,
          // Re-installing the same hash refreshes its recency so it stays in
          // the retained window.
          set: { recordedAt: new Date() },
        });
    },
    /** Manifests for the most-recent `limit` hashes (newest first). */
    async recent(limit: number): Promise<ManifestEntry[][]> {
      const rows = await db
        .select({ manifest: scriptPackageLockfileHistory.manifest })
        .from(scriptPackageLockfileHistory)
        .orderBy(desc(scriptPackageLockfileHistory.recordedAt))
        .limit(limit);
      return rows.map((r) => r.manifest);
    },
    /** Hashes to keep (the most-recent `limit`); used to prune the rest. */
    async retainedHashes(limit: number): Promise<string[]> {
      const rows = await db
        .select({ lockfileHash: scriptPackageLockfileHistory.lockfileHash })
        .from(scriptPackageLockfileHistory)
        .orderBy(desc(scriptPackageLockfileHistory.recordedAt))
        .limit(limit);
      return rows.map((r) => r.lockfileHash);
    },
    /** Prune history rows older than the most-recent `keep` hashes. */
    async pruneOlderThan(keep: number): Promise<void> {
      const keepHashes = await this.retainedHashes(keep);
      if (keepHashes.length === 0) return;
      await db
        .delete(scriptPackageLockfileHistory)
        .where(
          sql`${scriptPackageLockfileHistory.lockfileHash} NOT IN (${sql.join(
            keepHashes.map((h) => sql`${h}`),
            sql`, `,
          )})`,
        );
    },
  };
}

// ─── Satellite sync state store ────────────────────────────────────────────

type SatelliteSchema = {
  scriptPackageSatelliteState: typeof scriptPackageSatelliteState;
};

export function createSatelliteStateStore(db: SafeDatabase<SatelliteSchema>) {
  return {
    async list(): Promise<SatelliteSyncState[]> {
      const rows = await db.select().from(scriptPackageSatelliteState);
      return rows.map((r) => ({
        satelliteId: r.satelliteId,
        lockfileHash: r.lockfileHash,
        status: r.status as SatelliteSyncState["status"],
        errorMessage: r.errorMessage,
        syncedAt: r.syncedAt,
      }));
    },
    async report(input: {
      satelliteId: string;
      lockfileHash: string | null;
      status: SatelliteSyncState["status"];
      errorMessage?: string | null;
    }): Promise<void> {
      const set = {
        lockfileHash: input.lockfileHash,
        status: input.status,
        errorMessage: input.errorMessage ?? null,
        syncedAt: new Date(),
      };
      await db
        .insert(scriptPackageSatelliteState)
        .values({ satelliteId: input.satelliteId, ...set })
        .onConflictDoUpdate({
          target: scriptPackageSatelliteState.satelliteId,
          set,
        });
    },
  };
}

// ─── Vulnerability-audit store ─────────────────────────────────────────────

type AuditSchema = {
  scriptPackageAuditAdvisory: typeof scriptPackageAuditAdvisory;
  scriptPackageAuditState: typeof scriptPackageAuditState;
};

const DEFAULT_AUDIT_STATE: AuditState = {
  lastRunAt: null,
  lockfileHash: null,
  total: 0,
  counts: { low: 0, moderate: 0, high: 0, critical: 0 },
  errorMessage: null,
};

function auditRowToAdvisory(r: {
  packageName: string;
  advisoryId: string;
  title: string;
  severity: AuditAdvisory["severity"];
  vulnerableVersions: string;
  url: string | null;
  cvssScore: number | null;
}): AuditAdvisory {
  return {
    packageName: r.packageName,
    advisoryId: r.advisoryId,
    title: r.title,
    severity: r.severity,
    vulnerableVersions: r.vulnerableVersions,
    url: r.url,
    cvssScore: r.cvssScore,
  };
}

/**
 * Persists the audit findings (cluster-wide source of truth) + the singleton
 * last-run summary. The on-disk node_modules tree is pod-local; advisories
 * live here so any pod returns the same answer (state-and-scale rule).
 */
export function createAuditStore(db: SafeDatabase<AuditSchema>) {
  return {
    /** Advisories stored for a given lockfile hash (sorted for stable diffing). */
    async advisoriesForHash(lockfileHash: string): Promise<AuditAdvisory[]> {
      const rows = await db
        .select()
        .from(scriptPackageAuditAdvisory)
        .where(eq(scriptPackageAuditAdvisory.lockfileHash, lockfileHash));
      return rows
        .map((r) => auditRowToAdvisory(r))
        .toSorted((a, b) =>
          a.packageName === b.packageName
            ? a.advisoryId.localeCompare(b.advisoryId)
            : a.packageName.localeCompare(b.packageName),
        );
    },

    /**
     * Every stored advisory, of any lockfile hash: the findings the last
     * passes reported, so the next pass can clear the ones that went away.
     */
    async allAdvisories(): Promise<AuditAdvisory[]> {
      const rows = await db.select().from(scriptPackageAuditAdvisory);
      return rows.map((r) => auditRowToAdvisory(r));
    },

    /**
     * Replace the entire advisory set for a hash with `advisories`. Done in one
     * transaction so a reader never sees a half-written set.
     */
    async replaceForHash(input: {
      lockfileHash: string;
      advisories: AuditAdvisory[];
    }): Promise<void> {
      const { lockfileHash, advisories } = input;
      await db.transaction(async (tx) => {
        await tx
          .delete(scriptPackageAuditAdvisory)
          .where(eq(scriptPackageAuditAdvisory.lockfileHash, lockfileHash));
        if (advisories.length > 0) {
          await tx.insert(scriptPackageAuditAdvisory).values(
            advisories.map((a) => ({
              lockfileHash,
              advisoryId: a.advisoryId,
              packageName: a.packageName,
              title: a.title,
              severity: a.severity,
              vulnerableVersions: a.vulnerableVersions,
              url: a.url,
              cvssScore: a.cvssScore,
            })),
          );
        }
      });
    },

    /** Drop advisories for hashes no longer relevant (housekeeping). */
    async pruneHashesNotIn(keepHashes: string[]): Promise<void> {
      if (keepHashes.length === 0) {
        await db.delete(scriptPackageAuditAdvisory);
        return;
      }
      await db
        .delete(scriptPackageAuditAdvisory)
        .where(
          sql`${scriptPackageAuditAdvisory.lockfileHash} NOT IN (${sql.join(
            keepHashes.map((h) => sql`${h}`),
            sql`, `,
          )})`,
        );
    },

    async getState(): Promise<AuditState> {
      const [row] = await db
        .select()
        .from(scriptPackageAuditState)
        .where(eq(scriptPackageAuditState.id, SINGLETON))
        .limit(1);
      if (!row) return DEFAULT_AUDIT_STATE;
      return {
        lastRunAt: row.lastRunAt,
        lockfileHash: row.lockfileHash,
        total: row.total,
        counts: {
          low: row.countLow,
          moderate: row.countModerate,
          high: row.countHigh,
          critical: row.countCritical,
        },
        errorMessage: row.errorMessage,
      };
    },

    /** Record a successful run summary. */
    async recordRun(input: {
      lockfileHash: string | null;
      total: number;
      counts: AuditState["counts"];
    }): Promise<void> {
      const set = {
        lastRunAt: new Date(),
        lockfileHash: input.lockfileHash,
        total: input.total,
        countLow: input.counts.low,
        countModerate: input.counts.moderate,
        countHigh: input.counts.high,
        countCritical: input.counts.critical,
        errorMessage: null,
      };
      await db
        .insert(scriptPackageAuditState)
        .values({ id: SINGLETON, ...set })
        .onConflictDoUpdate({ target: scriptPackageAuditState.id, set });
    },

    /** Record a failed run (keeps prior counts; surfaces the error). */
    async recordError(message: string): Promise<void> {
      const set = { lastRunAt: new Date(), errorMessage: message };
      await db
        .insert(scriptPackageAuditState)
        .values({ id: SINGLETON, ...set })
        .onConflictDoUpdate({ target: scriptPackageAuditState.id, set });
    },
  };
}

export type AuditStore = ReturnType<typeof createAuditStore>;
