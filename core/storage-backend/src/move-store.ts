import { and, eq, lt, ne, or } from "drizzle-orm";
import type { SafeDatabase } from "@checkstack/backend-api";
import type { MoveState, StorageSizeClass } from "@checkstack/storage-common";
import { storageMove } from "./schema";

/** Persistent progress of a move, one row per size class (shared by every pod). */
export interface MoveStore {
  get(args: { sizeClass: StorageSizeClass }): Promise<MoveState>;
  /**
   * Claim the class for a new move. False when one is already running (and
   * still alive). A running move that stopped updating for `staleMs` is
   * treated as crashed and re-claimed.
   */
  claim(args: {
    sizeClass: StorageSizeClass;
    target: string;
    total: number;
    staleMs: number;
  }): Promise<boolean>;
  progress(args: {
    sizeClass: StorageSizeClass;
    moved: number;
    bytesMoved: number;
    missingObjects: string[];
    missing: number;
  }): Promise<void>;
  complete(args: { sizeClass: StorageSizeClass }): Promise<void>;
  fail(args: { sizeClass: StorageSizeClass; message: string }): Promise<void>;
  /** A running move that has not updated for `staleMs`: crashed on a pod that died. */
  findStale(args: { staleMs: number }): Promise<MoveState[]>;
  /**
   * Re-arm a stale move for a resumer (bumps its heartbeat). True for exactly
   * one caller: the first pod to notice a crashed move owns the resume.
   */
  resume(args: {
    sizeClass: StorageSizeClass;
    staleMs: number;
  }): Promise<boolean>;
}

type Schema = { storageMove: typeof storageMove };

function idle(sizeClass: StorageSizeClass): MoveState {
  return {
    sizeClass,
    status: "idle",
    target: null,
    total: 0,
    moved: 0,
    bytesMoved: 0,
    missing: 0,
    missingObjects: [],
    error: null,
    startedAt: null,
    finishedAt: null,
  };
}

function toState(row: typeof storageMove.$inferSelect): MoveState {
  return {
    sizeClass: row.sizeClass as StorageSizeClass,
    status: row.status as MoveState["status"],
    target: row.target,
    total: row.total,
    moved: row.moved,
    bytesMoved: row.bytesMoved,
    missing: row.missing,
    missingObjects: row.missingObjects,
    error: row.error,
    startedAt: row.startedAt,
    finishedAt: row.finishedAt,
  };
}

export function createMoveStore({
  db,
}: {
  db: SafeDatabase<Schema>;
}): MoveStore {
  return {
    async get({ sizeClass }) {
      const [row] = await db
        .select()
        .from(storageMove)
        .where(eq(storageMove.sizeClass, sizeClass))
        .limit(1);
      return row ? toState(row) : idle(sizeClass);
    },

    async claim({ sizeClass, target, total, staleMs }) {
      const now = new Date();
      await db
        .insert(storageMove)
        .values({ sizeClass })
        .onConflictDoNothing({ target: storageMove.sizeClass });
      const staleBefore = new Date(now.getTime() - staleMs);
      const claimed = await db
        .update(storageMove)
        .set({
          status: "running",
          target,
          total,
          moved: 0,
          bytesMoved: 0,
          missing: 0,
          missingObjects: [],
          error: null,
          startedAt: now,
          finishedAt: null,
          updatedAt: now,
        })
        .where(
          and(
            eq(storageMove.sizeClass, sizeClass),
            or(
              ne(storageMove.status, "running"),
              lt(storageMove.updatedAt, staleBefore),
            ),
          ),
        )
        .returning({ sizeClass: storageMove.sizeClass });
      return claimed.length > 0;
    },

    async progress({ sizeClass, moved, bytesMoved, missing, missingObjects }) {
      await db
        .update(storageMove)
        .set({
          moved,
          bytesMoved,
          missing,
          missingObjects,
          updatedAt: new Date(),
        })
        .where(eq(storageMove.sizeClass, sizeClass));
    },

    async complete({ sizeClass }) {
      const now = new Date();
      await db
        .update(storageMove)
        .set({ status: "completed", finishedAt: now, updatedAt: now })
        .where(eq(storageMove.sizeClass, sizeClass));
    },

    async fail({ sizeClass, message }) {
      const now = new Date();
      await db
        .update(storageMove)
        .set({
          status: "error",
          error: message.slice(0, 2000),
          finishedAt: now,
          updatedAt: now,
        })
        .where(eq(storageMove.sizeClass, sizeClass));
    },

    async findStale({ staleMs }) {
      const staleBefore = new Date(Date.now() - staleMs);
      const rows = await db
        .select()
        .from(storageMove)
        .where(
          and(
            eq(storageMove.status, "running"),
            lt(storageMove.updatedAt, staleBefore),
          ),
        );
      return rows.map((row) => toState(row));
    },

    async resume({ sizeClass, staleMs }) {
      const now = new Date();
      const staleBefore = new Date(now.getTime() - staleMs);
      const resumed = await db
        .update(storageMove)
        .set({ updatedAt: now })
        .where(
          and(
            eq(storageMove.sizeClass, sizeClass),
            eq(storageMove.status, "running"),
            lt(storageMove.updatedAt, staleBefore),
          ),
        )
        .returning({ sizeClass: storageMove.sizeClass });
      return resumed.length > 0;
    },
  };
}
