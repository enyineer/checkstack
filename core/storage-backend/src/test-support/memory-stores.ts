import type {
  MoveState,
  NamespaceGcState,
  StorageSizeClass,
} from "@checkstack/storage-common";
import type { GcStateStore } from "../gc";
import type { MoveStore } from "../move-store";

/** In-memory MoveStore with the same claim/stale semantics as the SQL one. */
export function createMemoryMoveStore({
  now = () => Date.now(),
}: { now?: () => number } = {}): MoveStore & {
  states: Map<StorageSizeClass, MoveState & { updatedAt: number }>;
} {
  const states = new Map<StorageSizeClass, MoveState & { updatedAt: number }>();
  const read = (sizeClass: StorageSizeClass) =>
    states.get(sizeClass) ?? {
      sizeClass,
      status: "idle" as const,
      target: null,
      total: 0,
      moved: 0,
      bytesMoved: 0,
      missing: 0,
      missingObjects: [],
      error: null,
      startedAt: null,
      finishedAt: null,
      updatedAt: 0,
    };
  const strip = ({
    updatedAt,
    ...state
  }: MoveState & { updatedAt: number }): MoveState => {
    void updatedAt;
    return state;
  };
  return {
    states,
    async get({ sizeClass }) {
      return strip(read(sizeClass));
    },
    async claim({ sizeClass, target, total, staleMs }) {
      const current = read(sizeClass);
      if (current.status === "running" && now() - current.updatedAt < staleMs)
        return false;
      states.set(sizeClass, {
        sizeClass,
        status: "running",
        target,
        total,
        moved: 0,
        bytesMoved: 0,
        missing: 0,
        missingObjects: [],
        error: null,
        startedAt: new Date(now()),
        finishedAt: null,
        updatedAt: now(),
      });
      return true;
    },
    async progress({ sizeClass, moved, bytesMoved, missing, missingObjects }) {
      states.set(sizeClass, {
        ...read(sizeClass),
        moved,
        bytesMoved,
        missing,
        missingObjects: [...missingObjects],
        updatedAt: now(),
      });
    },
    async complete({ sizeClass }) {
      states.set(sizeClass, {
        ...read(sizeClass),
        status: "completed",
        finishedAt: new Date(now()),
        updatedAt: now(),
      });
    },
    async fail({ sizeClass, message }) {
      states.set(sizeClass, {
        ...read(sizeClass),
        status: "error",
        error: message,
        finishedAt: new Date(now()),
        updatedAt: now(),
      });
    },
    async findStale({ staleMs }) {
      return [...states.values()]
        .filter((s) => s.status === "running" && now() - s.updatedAt >= staleMs)
        .map((s) => strip(s));
    },
    async resume({ sizeClass, staleMs }) {
      const current = read(sizeClass);
      if (current.status !== "running" || now() - current.updatedAt < staleMs)
        return false;
      states.set(sizeClass, { ...current, updatedAt: now() });
      return true;
    },
  };
}

export function createMemoryGcState(): GcStateStore {
  const states = new Map<string, NamespaceGcState>();
  return {
    async get({ namespace }) {
      return (
        states.get(namespace) ?? {
          lastRunAt: null,
          lastDeleted: 0,
          lastBytesReclaimed: 0,
          totalBytesReclaimed: 0,
        }
      );
    },
    async all() {
      return new Map(states);
    },
    async record({ namespace, deleted, bytesReclaimed }) {
      const previous = states.get(namespace);
      states.set(namespace, {
        lastRunAt: new Date(),
        lastDeleted: deleted,
        lastBytesReclaimed: bytesReclaimed,
        totalBytesReclaimed:
          (previous?.totalBytesReclaimed ?? 0) + bytesReclaimed,
      });
    },
  };
}
