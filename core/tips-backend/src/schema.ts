import {
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
} from "drizzle-orm/pg-core";

/**
 * Records that a given user has dismissed a given tip.
 *
 * The composite primary key on (userId, tipId) makes dismissal idempotent —
 * issuing `dismiss` twice for the same tip is a no-op.
 */
export const userTipDismissal = pgTable(
  "user_tip_dismissal",
  {
    userId: text("user_id").notNull(),
    tipId: text("tip_id").notNull(),
    dismissedAt: timestamp("dismissed_at").defaultNow().notNull(),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.userId, t.tipId] }),
  }),
);

/**
 * What the welcome tour remembers per person and chapter. One row per
 * (user, chapter); lives in the shared database so every pod and device agrees.
 *
 * `usableLevel` is the capability fingerprint of that chapter: the level the
 * person could use when they last saw or acknowledged it. A later, higher level
 * (a team role or capability gained) makes the chapter "new for you" again.
 * "Don't ask again" is NOT here: it is a tip dismissal (`user_tip_dismissal`,
 * tip id `tips.tour.mute.<chapterId>`), so "Show tips again" restores it.
 */
export const tourChapterProgress = pgTable(
  "tour_chapter_progress",
  {
    userId: text("user_id").notNull(),
    chapterId: text("chapter_id").notNull(),
    state: text("state").notNull().default("offered"),
    seenVersion: integer("seen_version").notNull().default(0),
    usableLevel: text("usable_level"),
    snoozedUntil: timestamp("snoozed_until"),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.userId, t.chapterId] }),
  }),
);

/**
 * Exists once the person answered the welcome card (took a chapter, or "Not
 * now"). Before that, the Home welcome card is shown instead of "new for you"
 * prompts. `fingerprint` hashes their teams, team-role reach and usable
 * chapters at the last acknowledgement, so a membership or role change is
 * visible as one string compare.
 */
export const tourBaseline = pgTable("tour_baseline", {
  userId: text("user_id").primaryKey(),
  fingerprint: text("fingerprint").notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});
