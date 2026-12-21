import { eq, gt, lt } from "drizzle-orm";
import { hostname } from "node:os";
import type { SafeDatabase } from "@checkstack/backend-api";
import type {
  PodVisibility,
  PodVisibilityEntry,
  StorageSizeClass,
} from "@checkstack/storage-common";
import type { AdapterConfigStore } from "./adapter-config";
import type { AdapterRegistry } from "./adapter-registry";
import type { AdapterConnector } from "./storage-service";
import { storagePodReport } from "./schema";

/** How often each pod refreshes its marker and report. */
export const VISIBILITY_INTERVAL_MS = 30 * 1000;
/** A marker or report older than this is a pod that left. */
export const VISIBILITY_FRESH_MS = 100 * 1000;

/** A pod id that survives restarts of the process but not of the container. */
export function newPodId({
  host = hostname(),
}: { host?: string } = {}): string {
  return `${host}-${crypto.randomUUID().slice(0, 8)}`;
}

/** One pod's report: which peers' fresh markers it found in the shared location. */
export interface PodReport {
  podId: string;
  adapterId: string;
  lastSeenAt: Date;
  seesPodIds: string[];
}

/**
 * Decide, from the pods' reports, whether every running pod sees every other
 * running pod through the shared location. A running pod is one whose report is
 * fresh; a pod that sees a marker of a pod that left is not a problem, a pod
 * that cannot see a running peer is.
 */
export function evaluateVisibility({
  adapterId,
  sizeClasses,
  reports,
  thisPodId,
  now,
  freshMs = VISIBILITY_FRESH_MS,
}: {
  adapterId: string;
  sizeClasses: StorageSizeClass[];
  reports: readonly PodReport[];
  thisPodId: string;
  now: number;
  freshMs?: number;
}): PodVisibility {
  const live = reports.filter(
    (report) =>
      report.adapterId === adapterId &&
      now - report.lastSeenAt.getTime() <= freshMs,
  );
  const livePodIds = live.map((report) => report.podId);
  const pods: PodVisibilityEntry[] = live
    .map((report) => {
      const sees = new Set(report.seesPodIds);
      return {
        podId: report.podId,
        thisPod: report.podId === thisPodId,
        lastSeenAt: report.lastSeenAt,
        seesPodIds: [...sees].toSorted(),
        missingPodIds: livePodIds
          .filter((podId) => podId !== report.podId && !sees.has(podId))
          .toSorted(),
      };
    })
    .toSorted((a, b) => a.podId.localeCompare(b.podId));
  const allVisible = pods.every((pod) => pod.missingPodIds.length === 0);
  const blind = pods.filter((pod) => pod.missingPodIds.length > 0);
  return {
    adapterId,
    sizeClasses,
    pods,
    allVisible,
    ...(allVisible
      ? {}
      : {
          warning:
            `${blind.length} of ${pods.length} running instance(s) cannot see the files of the others through this folder. ` +
            "Mount the same shared folder on every instance (it must allow writes from several servers), or use S3-compatible storage; " +
            "otherwise an object written by one instance is missing for the rest.",
        }),
  };
}

type Schema = { storagePodReport: typeof storagePodReport };

export interface PodReportStore {
  upsert(args: { report: PodReport }): Promise<void>;
  remove(args: { podId: string }): Promise<void>;
  /** Reports newer than `freshMs`. */
  recent(args: { freshMs: number }): Promise<PodReport[]>;
  /** Drop reports of pods that left long ago. */
  prune(args: { olderThanMs: number }): Promise<void>;
}

export function createPodReportStore({
  db,
}: {
  db: SafeDatabase<Schema>;
}): PodReportStore {
  return {
    async upsert({ report }) {
      await db
        .insert(storagePodReport)
        .values(report)
        .onConflictDoUpdate({
          target: [storagePodReport.podId, storagePodReport.adapterId],
          set: { lastSeenAt: report.lastSeenAt, seesPodIds: report.seesPodIds },
        });
    },
    async remove({ podId }) {
      await db
        .delete(storagePodReport)
        .where(eq(storagePodReport.podId, podId));
    },
    async recent({ freshMs }) {
      const since = new Date(Date.now() - freshMs);
      const rows = await db
        .select()
        .from(storagePodReport)
        .where(gt(storagePodReport.lastSeenAt, since));
      return rows.map((row) => ({
        podId: row.podId,
        adapterId: row.adapterId,
        lastSeenAt: row.lastSeenAt,
        seesPodIds: row.seesPodIds,
      }));
    },
    async prune({ olderThanMs }) {
      const before = new Date(Date.now() - olderThanMs);
      // `lt` maps the Date like the column does (UTC); a raw sql parameter would not.
      await db
        .delete(storagePodReport)
        .where(lt(storagePodReport.lastSeenAt, before));
    },
  };
}

/**
 * The adapters of the current selection that need a visibility check
 * (`sharedAcrossPods: "verify"`), with the size classes they serve.
 */
export async function adaptersToVerify({
  registry,
  configs,
}: {
  registry: AdapterRegistry;
  configs: AdapterConfigStore;
}): Promise<Map<string, StorageSizeClass[]>> {
  const out = new Map<string, StorageSizeClass[]>();
  for (const sizeClass of ["small", "large"] as const) {
    const adapterId = await configs.selectedAdapterId({ sizeClass });
    if (!adapterId) continue;
    const adapter = registry.get(adapterId);
    if (adapter?.capabilities.sharedAcrossPods !== "verify") continue;
    out.set(adapterId, [...(out.get(adapterId) ?? []), sizeClass]);
  }
  return out;
}

/**
 * Run one visibility round on THIS pod: write the pod's marker into the shared
 * location, read the markers of the others, and report what it saw. Called on
 * a timer from every pod, so the report table always holds each running pod's
 * own view.
 */
export async function reportVisibility({
  podId,
  registry,
  configs,
  connect,
  reports,
  now = () => Date.now(),
}: {
  podId: string;
  registry: AdapterRegistry;
  configs: AdapterConfigStore;
  connect: AdapterConnector;
  reports: PodReportStore;
  now?: () => number;
}): Promise<void> {
  const verify = await adaptersToVerify({ registry, configs });
  for (const adapterId of verify.keys()) {
    const connected = await connect({ adapterId });
    const markers = connected.backend.markers;
    if (!markers) continue;
    await markers.write({ podId });
    const found = await markers.list();
    const fresh = found
      .filter(
        (marker) => now() - marker.writtenAt.getTime() <= VISIBILITY_FRESH_MS,
      )
      .map((marker) => marker.podId);
    await reports.upsert({
      report: {
        podId,
        adapterId,
        lastSeenAt: new Date(now()),
        seesPodIds: [...new Set([...fresh, podId])],
      },
    });
  }
}

/** The pod-visibility rows of the Storage page. */
export async function loadVisibility({
  registry,
  configs,
  reports,
  thisPodId,
}: {
  registry: AdapterRegistry;
  configs: AdapterConfigStore;
  reports: PodReportStore;
  thisPodId: string;
}): Promise<PodVisibility[]> {
  const verify = await adaptersToVerify({ registry, configs });
  if (verify.size === 0) return [];
  const recent = await reports.recent({ freshMs: VISIBILITY_FRESH_MS * 2 });
  return [...verify.entries()].map(([adapterId, sizeClasses]) =>
    evaluateVisibility({
      adapterId,
      sizeClasses,
      reports: recent,
      thisPodId,
      now: Date.now(),
    }),
  );
}
