import { and, eq, inArray, lt, or } from "drizzle-orm";
import type { SafeDatabase } from "@checkstack/backend-api";
import {
  speechDownloadLeases,
  speechInstalls,
  speechPodInstalls,
  type SpeechInstallPins,
  type SpeechPackReport,
  type SpeechRemoteSettings,
} from "../schema";
import type * as schema from "../schema";
import type { PodEntryState, ReconcilerLeases } from "./reconciler";

type Db = SafeDatabase<typeof schema>;

/** A pod that has not reported for this long is gone. */
export const POD_ROW_TTL_MS = 3 * 30_000;

export interface InstallRow {
  entryId: string;
  pins: SpeechInstallPins;
  settings: SpeechRemoteSettings | null;
  installedBy: string;
  installedAt: Date;
  licenseAcknowledgedBy: string | null;
  licenseAcknowledgedAt: Date | null;
}

export interface PodRow {
  podId: string;
  podLabel: string;
  entryId: string;
  state: "installing" | "ready" | "failed";
  reason: string | null;
  progress: number | null;
  /** Entries with packs: each installed pack's state on that server. */
  packs?: Record<string, SpeechPackReport> | null;
  cpuCores: number;
  arch: string;
  updatedAt: Date;
}

/** Postgres access of the speech library: desired state, per-pod status and download leases. */
export function createLibraryStore({ db }: { db: Db }) {
  return {
    async listInstalls(): Promise<InstallRow[]> {
      return db.select().from(speechInstalls);
    },

    async getInstall({
      entryId,
    }: {
      entryId: string;
    }): Promise<InstallRow | undefined> {
      const [row] = await db
        .select()
        .from(speechInstalls)
        .where(eq(speechInstalls.entryId, entryId));
      return row;
    },

    /** Insert or replace the desired state of one entry. */
    async upsertInstall(
      row: Omit<InstallRow, "installedAt"> & { installedAt?: Date },
    ): Promise<void> {
      const values = { ...row, installedAt: row.installedAt ?? new Date() };
      await db
        .insert(speechInstalls)
        .values(values)
        .onConflictDoUpdate({
          target: speechInstalls.entryId,
          set: {
            pins: values.pins,
            settings: values.settings,
            installedBy: values.installedBy,
            installedAt: values.installedAt,
            licenseAcknowledgedBy: values.licenseAcknowledgedBy,
            licenseAcknowledgedAt: values.licenseAcknowledgedAt,
          },
        });
    },

    /**
     * Change the pins of one install in ONE transaction with the row locked, so
     * two packs added at the same time (on any pods) are both kept. `change`
     * answers undefined to remove the install.
     */
    async changeInstall({
      entryId,
      change,
    }: {
      entryId: string;
      change: (
        current: InstallRow | undefined,
      ) => (Omit<InstallRow, "installedAt" | "entryId">) | undefined;
    }): Promise<void> {
      await db.transaction(async (tx) => {
        // A placeholder to lock: without a row two first installs would race.
        await tx
          .insert(speechInstalls)
          .values({ entryId, pins: { artifacts: [] }, installedBy: "" })
          .onConflictDoNothing({ target: speechInstalls.entryId });
        const [row] = await tx
          .select()
          .from(speechInstalls)
          .where(eq(speechInstalls.entryId, entryId))
          .for("update");
        const current = row && row.installedBy !== "" ? row : undefined;
        const next = change(current);
        if (next === undefined) {
          await tx
            .delete(speechInstalls)
            .where(eq(speechInstalls.entryId, entryId));
          await tx
            .delete(speechPodInstalls)
            .where(eq(speechPodInstalls.entryId, entryId));
          return;
        }
        await tx
          .update(speechInstalls)
          .set({ ...next, installedAt: current?.installedAt ?? new Date() })
          .where(eq(speechInstalls.entryId, entryId));
      });
    },

    /** Insert the desired state of an entry only when none exists (a boot-time import that races across pods). True when inserted. */
    async insertInstallIfAbsent(
      row: Omit<InstallRow, "installedAt"> & { installedAt?: Date },
    ): Promise<boolean> {
      const inserted = await db
        .insert(speechInstalls)
        .values({ ...row, installedAt: row.installedAt ?? new Date() })
        .onConflictDoNothing({ target: speechInstalls.entryId })
        .returning({ entryId: speechInstalls.entryId });
      return inserted.length > 0;
    },

    async deleteInstall({ entryId }: { entryId: string }): Promise<void> {
      await db
        .delete(speechInstalls)
        .where(eq(speechInstalls.entryId, entryId));
      await db
        .delete(speechPodInstalls)
        .where(eq(speechPodInstalls.entryId, entryId));
    },

    async reportPod({
      podId,
      podLabel,
      entryId,
      status,
      cpuCores,
      arch,
    }: {
      podId: string;
      podLabel: string;
      entryId: string;
      status: PodEntryState;
      cpuCores: number;
      arch: string;
    }): Promise<void> {
      const values = {
        podId,
        entryId,
        podLabel,
        state: status.state,
        reason: status.state === "failed" ? status.reason : null,
        progress:
          status.state === "installing" ? (status.progress ?? null) : null,
        packs: status.packs ?? null,
        cpuCores,
        arch,
        updatedAt: new Date(),
      };
      await db
        .insert(speechPodInstalls)
        .values(values)
        .onConflictDoUpdate({
          target: [speechPodInstalls.podId, speechPodInstalls.entryId],
          set: values,
        });
    },

    /** Fresh pod reports; deletes the rows of pods that stopped reporting. */
    async listPodRows({ now = new Date() }: { now?: Date } = {}): Promise<
      PodRow[]
    > {
      const cutoff = new Date(now.getTime() - POD_ROW_TTL_MS);
      await db
        .delete(speechPodInstalls)
        .where(lt(speechPodInstalls.updatedAt, cutoff));
      return db.select().from(speechPodInstalls);
    },

    async forgetPodEntry({
      podId,
      entryId,
    }: {
      podId: string;
      entryId: string;
    }): Promise<void> {
      await db
        .delete(speechPodInstalls)
        .where(
          and(
            eq(speechPodInstalls.podId, podId),
            eq(speechPodInstalls.entryId, entryId),
          ),
        );
    },

    async forgetPod({ podId }: { podId: string }): Promise<void> {
      await db
        .delete(speechPodInstalls)
        .where(eq(speechPodInstalls.podId, podId));
    },

    /** Every SHA-256 the desired state still pins (what the storage clean-up must keep). */
    async referencedSha256(): Promise<string[]> {
      const rows = await db
        .select({ pins: speechInstalls.pins })
        .from(speechInstalls);
      return rows.flatMap((row) =>
        row.pins.artifacts.flatMap((artifact) =>
          Object.values(artifact.sources).map((source) => source.sha256),
        ),
      );
    },

    /** Pods that report an entry, by pod id (a test seam). */
    async podsReporting({
      entryIds,
    }: {
      entryIds: string[];
    }): Promise<string[]> {
      if (entryIds.length === 0) return [];
      const rows = await db
        .select({ podId: speechPodInstalls.podId })
        .from(speechPodInstalls)
        .where(inArray(speechPodInstalls.entryId, entryIds));
      return [...new Set(rows.map((row) => row.podId))];
    },
  };
}

export type LibraryStore = ReturnType<typeof createLibraryStore>;

/**
 * The download lease as one atomic statement (compare-and-set): the row is
 * taken when absent, expired, or already ours. No pod-local lock is involved,
 * so exactly one pod in the cluster downloads a file upstream.
 *
 * TIME ZONES: `expires_at` is a `timestamp` WITHOUT time zone, holding UTC. Every
 * comparison therefore binds a `Date` through the column (drizzle sends its ISO
 * string); comparing against SQL `now()` would convert to the SESSION time zone
 * and make a lease look expired for hours on a server that is not on UTC.
 */
export function createDatabaseLeases({
  db,
  now = () => new Date(),
}: {
  db: Db;
  now?: () => Date;
}): ReconcilerLeases {
  return {
    async acquire({ sha256, holder, ttlMs }) {
      const current = now();
      const expiresAt = new Date(current.getTime() + ttlMs);
      const taken = await db
        .insert(speechDownloadLeases)
        .values({ sha256, holder, expiresAt })
        .onConflictDoUpdate({
          target: speechDownloadLeases.sha256,
          set: { holder, expiresAt },
          setWhere: or(
            lt(speechDownloadLeases.expiresAt, current),
            eq(speechDownloadLeases.holder, holder),
          ),
        })
        .returning({ holder: speechDownloadLeases.holder });
      return taken[0]?.holder === holder;
    },
    async release({ sha256, holder }) {
      await db
        .delete(speechDownloadLeases)
        .where(
          and(
            eq(speechDownloadLeases.sha256, sha256),
            eq(speechDownloadLeases.holder, holder),
          ),
        );
    },
  };
}
