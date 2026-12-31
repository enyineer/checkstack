/**
 * The init-container prefetch of the speech library: make this pod's data
 * volume match what the library installed, once, BEFORE the app starts (the
 * app's reconciler would do the same at boot; this just moves the wait out of
 * the pod's readiness window).
 *
 * It runs the SAME reconciler as the app (`reconcileSpeechEngines`). What differs
 * is only where the infrastructure comes from: the app gets it from the plugin
 * host, the `@checkstack/voice-speech-prefetch` command builds the same pieces
 * from the database (outbound network settings: mirror rules, proxy, trusted
 * certificates; the shared `voice-speech` storage; the download lease) and hands
 * them to {@link runPrefetch}. No code path downloads differently.
 *
 * Exit code of the command: 0 when every entry is ready (or nothing is installed),
 * 1 when one failed, 2 when it could not start (missing DATABASE_URL, ...).
 */
import type { SpeechLibraryEntry } from "@checkstack/voice-backend-api";
import { pinsOf } from "./library-service";
import {
  packGroupsOf,
  reconcileSpeechEngines,
  type DesiredEntry,
  type ReconcileResult,
  type ReconcilerDeps,
} from "./reconciler";
import type { LibraryStore } from "./store";

/** The infrastructure the reconciler needs; everything but how it reports. */
export type PrefetchDeps = Omit<ReconcilerDeps, "report" | "forgetEntry">;

/**
 * The entries the library installed (the database is the source of truth),
 * restricted to `only` when given. A connection (self-hosted server, cloud) and
 * an entry the running version no longer knows are skipped.
 */
export async function desiredFromInstalls({
  store,
  entries,
  only,
}: {
  store: Pick<LibraryStore, "listInstalls">;
  entries: readonly SpeechLibraryEntry[];
  only?: readonly string[];
}): Promise<{ desired: DesiredEntry[]; unknown: string[] }> {
  const installs = await store.listInstalls();
  const desired: DesiredEntry[] = [];
  const unknown: string[] = [];
  for (const row of installs) {
    if (only && only.length > 0 && !only.includes(row.entryId)) continue;
    const entry = entries.find(
      (candidate) => candidate.meta.id === row.entryId,
    );
    if (!entry) {
      unknown.push(row.entryId);
      continue;
    }
    if (entry.meta.setup !== "install" || entry.artifacts.length === 0)
      continue;
    desired.push({
      entryId: row.entryId,
      pins: row.pins,
      packs: packGroupsOf({ packs: entry.packs, pins: row.pins }),
    });
  }
  return { desired, unknown };
}

/**
 * Without a database (a manual run, the container round-trip test): install
 * the catalog's pinned artifacts of the entries named. An entry with variants
 * installs `variantId`, else its first (most preferred) variant.
 */
export function desiredFromCatalog({
  entries,
  entryIds,
  variantId,
  packIds: chosenPacks,
}: {
  entries: readonly SpeechLibraryEntry[];
  entryIds: readonly string[];
  variantId?: string;
  /** For an entry with packs; else its first pack. */
  packIds?: readonly string[];
}): DesiredEntry[] {
  return entryIds.map((entryId) => {
    const entry = entries.find((candidate) => candidate.meta.id === entryId);
    if (
      !entry ||
      entry.meta.setup !== "install" ||
      entry.artifacts.length === 0
    ) {
      throw new Error(
        `"${entryId}" is not an installable speech library entry.`,
      );
    }
    const chosen = entry.variants
      ? (variantId ?? entry.variants[0]?.artifactId)
      : undefined;
    const packIds = entry.packs
      ? [...(chosenPacks ?? entry.packs.slice(0, 1).map((pack) => pack.id))]
      : undefined;
    const pins = pinsOf({ entry, variantId: chosen, packIds });
    return {
      entryId,
      pins,
      packs: packGroupsOf({ packs: entry.packs, pins }),
    };
  });
}

export async function runPrefetch({
  desired,
  deps,
  log = (message: string) => console.log(message),
}: {
  desired: readonly DesiredEntry[];
  deps: PrefetchDeps;
  log?: (message: string) => void;
}): Promise<ReconcileResult> {
  return reconcileSpeechEngines({
    deps: {
      ...deps,
      log: deps.log ?? log,
      report: async ({ entryId, status }) => {
        if (status.state !== "installing") {
          log(
            `${entryId}: ${status.state}${status.state === "failed" ? ` (${status.reason})` : ""}`,
          );
        }
      },
      forgetEntry: async () => {},
    },
    desired: [...desired],
    // Only what is installed; nothing else on the volume is touched or removed.
    removeUnlisted: false,
  });
}
