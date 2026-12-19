import { extractErrorMessage } from "@checkstack/common";
import type { StorageSizeClass, MoveState } from "@checkstack/storage-common";
import type { AdapterConfigStore } from "./adapter-config";
import type { MoveStore } from "./move-store";
import type { NamespaceRegistry } from "./namespace-registry";
import type { ObjectIndex } from "./object-index";
import type { AdapterConnector } from "./storage-service";
import { verifySha256Stream } from "@checkstack/storage-backend-api";

/** A move whose heartbeat is older than this crashed and is resumed. */
export const MOVE_STALE_MS = 2 * 60 * 1000;
const BATCH = 100;
const MOVE_HEARTBEAT_MS = 30 * 1000;

export interface MoveDeps {
  namespaces: NamespaceRegistry;
  configs: AdapterConfigStore;
  index: ObjectIndex;
  moves: MoveStore;
  connect: AdapterConnector;
  /** Put the job for `sizeClass` on the queue (any pod runs it). */
  enqueue(args: { sizeClass: StorageSizeClass; nonce: string }): Promise<void>;
  logger: {
    debug(m: string): void;
    warn(m: string): void;
    error(m: string): void;
  };
}

const namespacesOf = ({
  namespaces,
  sizeClass,
}: {
  namespaces: NamespaceRegistry;
  sizeClass: StorageSizeClass;
}) =>
  namespaces
    .list()
    .filter((ns) => ns.sizeClass === sizeClass)
    .map((ns) => ns.id);

/**
 * Begin moving every object of `sizeClass` that is not on the class's chosen
 * adapter onto it. Claims the class (one move at a time across all pods) and
 * queues the worker; progress is read from the move store.
 */
export async function startMove({
  deps,
  sizeClass,
}: {
  deps: MoveDeps;
  sizeClass: StorageSizeClass;
}): Promise<{ started: boolean; reason?: string; state: MoveState }> {
  const selection = await deps.configs.classSelection({ sizeClass });
  if (selection.state !== "ready" || !selection.adapterId) {
    return {
      started: false,
      reason:
        selection.message ??
        `The ${sizeClass} class has no ready adapter to move files onto.`,
      state: await deps.moves.get({ sizeClass }),
    };
  }
  const ids = namespacesOf({ namespaces: deps.namespaces, sizeClass });
  const pending = await deps.index.countNotOnAdapter({
    namespaces: ids,
    adapterId: selection.adapterId,
  });
  if (pending.objects === 0) {
    return {
      started: false,
      reason: "Every file of this class is already on the chosen adapter.",
      state: await deps.moves.get({ sizeClass }),
    };
  }
  const claimed = await deps.moves.claim({
    sizeClass,
    target: selection.adapterId,
    total: pending.objects,
    staleMs: MOVE_STALE_MS,
  });
  if (!claimed) {
    return {
      started: false,
      reason: "A move of this class is already running.",
      state: await deps.moves.get({ sizeClass }),
    };
  }
  await deps.enqueue({ sizeClass, nonce: crypto.randomUUID() });
  return { started: true, state: await deps.moves.get({ sizeClass }) };
}

/**
 * The move worker: copy each object to the target adapter (streaming, hashed on
 * the way in), confirm the copy by size, flip the index row, then delete the
 * source copy. Re-derives its work set from the index each batch, so a crashed
 * move resumes where it stopped and a re-run copies nothing twice.
 */
export async function runMove({
  deps,
  sizeClass,
}: {
  deps: MoveDeps;
  sizeClass: StorageSizeClass;
}): Promise<void> {
  const state = await deps.moves.get({ sizeClass });
  if (state.status !== "running" || !state.target) return;
  const target = state.target;
  const ids = namespacesOf({ namespaces: deps.namespaces, sizeClass });
  let moved = state.moved;
  let bytesMoved = state.bytesMoved;

  // A single object can take minutes to copy: keep the heartbeat alive so
  // another pod does not mistake a slow copy for a crashed move.
  const keepAlive = setInterval(() => {
    void deps.moves.progress({ sizeClass, moved, bytesMoved }).catch(() => {});
  }, MOVE_HEARTBEAT_MS);

  try {
    const targetAdapter = await deps.connect({ adapterId: target });
    for (;;) {
      const batch = await deps.index.listNotOnAdapter({
        namespaces: ids,
        adapterId: target,
        limit: BATCH,
      });
      if (batch.length === 0) break;
      let progressed = 0;
      for (const object of batch) {
        const source = await deps.connect({ adapterId: object.adapterId });
        const read = await source.backend.get({
          namespace: object.namespace,
          sha256: object.sha256,
        });
        if (!read) {
          throw new Error(
            `${object.namespace}/${object.sha256} is missing from its adapter "${object.adapterId}"; it cannot be moved.`,
          );
        }
        // The target verifies SHA-256 + size while writing; verifying the read
        // as well catches a source that returns damaged bytes before they are
        // stored under the right name.
        await targetAdapter.backend.put({
          namespace: object.namespace,
          sha256: object.sha256,
          size: object.size,
          contentType: object.contentType,
          body: verifySha256Stream({
            stream: read.stream,
            sha256: object.sha256,
            size: object.size,
            label: `${object.namespace}/${object.sha256} read from "${object.adapterId}"`,
          }),
        });
        const confirmed = await targetAdapter.backend.head({
          namespace: object.namespace,
          sha256: object.sha256,
        });
        if (!confirmed || confirmed.size !== object.size) {
          throw new Error(
            `${object.namespace}/${object.sha256} did not arrive intact on "${target}".`,
          );
        }
        const flipped = await deps.index.moveRow({
          namespace: object.namespace,
          sha256: object.sha256,
          from: object.adapterId,
          to: target,
        });
        if (flipped) {
          await source.backend
            .delete({ namespace: object.namespace, sha256: object.sha256 })
            .catch((error) => {
              deps.logger.warn(
                `Moved ${object.namespace}/${object.sha256}; the old copy on "${object.adapterId}" could not be removed: ${extractErrorMessage(error)}`,
              );
            });
        }
        moved += 1;
        progressed += 1;
        bytesMoved += object.size;
        await deps.moves.progress({ sizeClass, moved, bytesMoved });
      }
      if (progressed === 0) break;
    }
    await deps.moves.complete({ sizeClass });
    deps.logger.debug(
      `Storage move of ${sizeClass} files to "${target}" finished (${moved} object(s)).`,
    );
  } catch (error) {
    const message = extractErrorMessage(error);
    deps.logger.error(
      `Storage move of ${sizeClass} files to "${target}" failed: ${message}`,
    );
    await deps.moves.fail({ sizeClass, message });
  } finally {
    clearInterval(keepAlive);
  }
}

/**
 * Resume moves that crashed with their pod: a move "running" whose heartbeat
 * stopped is touched (so exactly one resumer wins) and queued again. Safe on
 * every pod at startup and on a timer.
 */
export async function resumeStaleMoves({
  deps,
}: {
  deps: MoveDeps;
}): Promise<number> {
  let resumed = 0;
  for (const stale of await deps.moves.findStale({ staleMs: MOVE_STALE_MS })) {
    const owned = await deps.moves.resume({
      sizeClass: stale.sizeClass,
      staleMs: MOVE_STALE_MS,
    });
    if (!owned) continue;
    await deps.enqueue({
      sizeClass: stale.sizeClass,
      nonce: crypto.randomUUID(),
    });
    resumed += 1;
  }
  return resumed;
}
