import { and, eq, like } from "drizzle-orm";
import type { SafeDatabase } from "@checkstack/backend-api";
import {
  qualifyTipId,
  tourMuteTipLocalId,
  pluginMetadata,
  type TourProgress,
} from "@checkstack/tips-common";
import type { CapabilityLevel } from "@checkstack/common";
import * as schema from "./schema";

type Db = SafeDatabase<typeof schema>;

const LEVELS: ReadonlySet<string> = new Set([
  "view",
  "operate",
  "edit",
  "admin",
]);

function asLevel(value: string | null): CapabilityLevel | null {
  return value !== null && LEVELS.has(value) ? (value as CapabilityLevel) : null;
}

function asState(value: string): TourProgress["state"] {
  return value === "done" || value === "seen" ? value : "offered";
}

export async function readProgress({
  db,
  userId,
}: {
  db: Db;
  userId: string;
}): Promise<TourProgress[]> {
  const rows = await db
    .select()
    .from(schema.tourChapterProgress)
    .where(eq(schema.tourChapterProgress.userId, userId));
  return rows.map((row) => ({
    chapterId: row.chapterId,
    state: asState(row.state),
    seenVersion: row.seenVersion,
    usableLevel: asLevel(row.usableLevel),
    snoozedUntil: row.snoozedUntil,
  }));
}

export async function readBaseline({
  db,
  userId,
}: {
  db: Db;
  userId: string;
}): Promise<{ fingerprint: string } | undefined> {
  const rows = await db
    .select({ fingerprint: schema.tourBaseline.fingerprint })
    .from(schema.tourBaseline)
    .where(eq(schema.tourBaseline.userId, userId));
  return rows[0];
}

/** Record that a chapter was seen or done at this version and level. */
export async function writeSeen({
  db,
  userId,
  chapterId,
  version,
  level,
  state,
}: {
  db: Db;
  userId: string;
  chapterId: string;
  version: number;
  level: CapabilityLevel;
  state: "seen" | "done";
}): Promise<void> {
  const now = new Date();
  await db
    .insert(schema.tourChapterProgress)
    .values({
      userId,
      chapterId,
      state,
      seenVersion: version,
      usableLevel: level,
      snoozedUntil: null,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: [
        schema.tourChapterProgress.userId,
        schema.tourChapterProgress.chapterId,
      ],
      set: {
        // `done` is sticky: re-opening a finished chapter must not undo it.
        state: state === "done" ? "done" : undefined,
        seenVersion: version,
        usableLevel: level,
        snoozedUntil: null,
        updatedAt: now,
      },
    });
}

/** Snooze a prompt without acknowledging the chapter (it stays new). */
export async function writeSnooze({
  db,
  userId,
  chapterId,
  until,
}: {
  db: Db;
  userId: string;
  chapterId: string;
  until: Date;
}): Promise<void> {
  const now = new Date();
  await db
    .insert(schema.tourChapterProgress)
    .values({
      userId,
      chapterId,
      state: "offered",
      seenVersion: 0,
      usableLevel: null,
      snoozedUntil: until,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: [
        schema.tourChapterProgress.userId,
        schema.tourChapterProgress.chapterId,
      ],
      set: { snoozedUntil: until, updatedAt: now },
    });
}

/**
 * Take the welcome baseline: every usable chapter without a row is marked
 * offered at its current version and level, so only LATER changes are "new".
 */
export async function writeBaseline({
  db,
  userId,
  fingerprint,
  chapters,
}: {
  db: Db;
  userId: string;
  fingerprint: string;
  chapters: { chapterId: string; version: number; level: CapabilityLevel }[];
}): Promise<void> {
  const now = new Date();
  if (chapters.length > 0) {
    await db
      .insert(schema.tourChapterProgress)
      .values(
        chapters.map((chapter) => ({
          userId,
          chapterId: chapter.chapterId,
          state: "offered",
          seenVersion: chapter.version,
          usableLevel: chapter.level,
          snoozedUntil: null,
          updatedAt: now,
        })),
      )
      .onConflictDoNothing({
        target: [
          schema.tourChapterProgress.userId,
          schema.tourChapterProgress.chapterId,
        ],
      });
  }
  await db
    .insert(schema.tourBaseline)
    .values({ userId, fingerprint, updatedAt: now })
    .onConflictDoUpdate({
      target: schema.tourBaseline.userId,
      set: { fingerprint, updatedAt: now },
    });
}

/** "Don't ask again" is an ordinary tip dismissal, so one model restores it. */
export async function setMuted({
  db,
  userId,
  chapterId,
  muted,
}: {
  db: Db;
  userId: string;
  chapterId: string;
  muted: boolean;
}): Promise<void> {
  const tipId = qualifyTipId({ plugin: pluginMetadata, id: tourMuteTipLocalId({ chapterId }) });
  if (muted) {
    await db
      .insert(schema.userTipDismissal)
      .values([{ userId, tipId, dismissedAt: new Date() }])
      .onConflictDoNothing({
        target: [schema.userTipDismissal.userId, schema.userTipDismissal.tipId],
      });
    return;
  }
  await db
    .delete(schema.userTipDismissal)
    .where(
      and(
        eq(schema.userTipDismissal.userId, userId),
        eq(schema.userTipDismissal.tipId, tipId),
      ),
    );
}

/** Forget everything the tour knows about the person (also the welcome dismissal and mutes). */
export async function resetAll({
  db,
  userId,
}: {
  db: Db;
  userId: string;
}): Promise<void> {
  await db
    .delete(schema.tourChapterProgress)
    .where(eq(schema.tourChapterProgress.userId, userId));
  await db.delete(schema.tourBaseline).where(eq(schema.tourBaseline.userId, userId));
  await db
    .delete(schema.userTipDismissal)
    .where(
      and(
        eq(schema.userTipDismissal.userId, userId),
        like(schema.userTipDismissal.tipId, "tips.tour.%"),
      ),
    );
}

/** Account deletion: drop the person's tour rows. */
export async function deleteForUser({
  db,
  userId,
}: {
  db: Db;
  userId: string;
}): Promise<void> {
  await db
    .delete(schema.tourChapterProgress)
    .where(eq(schema.tourChapterProgress.userId, userId));
  await db.delete(schema.tourBaseline).where(eq(schema.tourBaseline.userId, userId));
}
