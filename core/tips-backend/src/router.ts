import { implement } from "@orpc/server";
import {
  autoAuthMiddleware,
  correlationMiddleware,
  type RpcContext,
  type RealUser,
  type SafeDatabase,
} from "@checkstack/backend-api";
import {
  buildTourSearch,
  canonicalChapterId,
  chapterPromise,
  snoozeUntil,
  tipsContract,
} from "@checkstack/tips-common";
import { ORPCError } from "@orpc/server";
import { and, eq, inArray } from "drizzle-orm";
import * as schema from "./schema";
import { createTourRegistry, type TourRegistry } from "./tour-registry";
import { resolveChapterAccess, type TeamFetchers } from "./chapter-access";
import * as tourStore from "./tour-store";

/** Server-side collaborators of the tour procedures. */
export interface TourRouterDeps {
  registry: TourRegistry;
  /** Team-side access questions answered by auth AS the user. */
  teamFetchersFor: (props: { userId: string }) => Promise<TeamFetchers>;
}

/**
 * Creates the tips router using contract-based implementation.
 *
 * Auth is automatically enforced via autoAuthMiddleware based on the
 * contract's meta.userType (all endpoints are userType: "user"), so each
 * call is scoped to the requesting user — there is no admin/cross-user
 * surface.
 */
export const createTipsRouter = (
  db: SafeDatabase<typeof schema>,
  tourDeps?: TourRouterDeps,
) => {
  const tour: TourRouterDeps = tourDeps ?? {
    registry: createTourRegistry(),
    teamFetchersFor: async () => ({
      canCreate: async () => false,
      accessibleTypes: async () => [],
    }),
  };
  const accessFor = async ({ user }: { user: RealUser }) =>
    resolveChapterAccess({
      chapters: tour.registry.chapters(),
      grantedRuleIds: user.accessRules ?? [],
      team: await tour.teamFetchersFor({ userId: user.id }),
    });

  const os = implement(tipsContract)
    .$context<RpcContext>()
    .use(correlationMiddleware)
    .use(autoAuthMiddleware);

  return os.router({
    listDismissed: os.listDismissed.handler(async ({ context }) => {
      const userId = (context.user as RealUser).id;

      const rows = await db
        .select({
          tipId: schema.userTipDismissal.tipId,
          dismissedAt: schema.userTipDismissal.dismissedAt,
        })
        .from(schema.userTipDismissal)
        .where(eq(schema.userTipDismissal.userId, userId));

      return { dismissed: rows };
    }),

    dismiss: os.dismiss.handler(async ({ input, context }) => {
      const userId = (context.user as RealUser).id;
      const { tipId } = input;

      // Idempotent: composite PK on (userId, tipId) means a re-dismiss is a no-op.
      await db
        .insert(schema.userTipDismissal)
        .values([
          {
            userId,
            tipId,
            dismissedAt: new Date(),
          },
        ])
        .onConflictDoNothing({
          target: [
            schema.userTipDismissal.userId,
            schema.userTipDismissal.tipId,
          ],
        });
    }),

    reset: os.reset.handler(async ({ input, context }) => {
      const userId = (context.user as RealUser).id;
      const { tipIds } = input;

      if (tipIds && tipIds.length > 0) {
        await db
          .delete(schema.userTipDismissal)
          .where(
            and(
              eq(schema.userTipDismissal.userId, userId),
              inArray(schema.userTipDismissal.tipId, tipIds),
            ),
          );
        return;
      }

      // Resetting everything replays onboarding: also restart the welcome tour
      // (progress, baseline) so the Home card and prompts come back.
      await tourStore.resetAll({ db, userId });
      await db
        .delete(schema.userTipDismissal)
        .where(eq(schema.userTipDismissal.userId, userId));
    }),

    getMyTour: os.getMyTour.handler(async ({ context }) => {
      const userId = (context.user as RealUser).id;
      const [progress, baseline] = await Promise.all([
        tourStore.readProgress({ db, userId }),
        tourStore.readBaseline({ db, userId }),
      ]);
      return {
        baselineTaken: baseline !== undefined,
        fingerprint: baseline?.fingerprint ?? null,
        progress,
      };
    }),

    listMyChapters: os.listMyChapters.handler(async ({ context }) => {
      const user = context.user as RealUser;
      const [access, progress] = await Promise.all([
        accessFor({ user }),
        tourStore.readProgress({ db, userId: user.id }),
      ]);
      const byId = new Map(progress.map((row) => [row.chapterId, row]));
      const chapters = [];
      for (const chapter of tour.registry.chapters()) {
        const entry = access.get(chapter.id);
        if (!entry) continue;
        const { level, steps } = entry;
        const record = byId.get(chapter.id);
        chapters.push({
          id: chapter.id,
          pluginId: chapter.pluginId,
          title: chapter.title,
          promise: chapterPromise({ chapter, level }),
          version: chapter.version,
          level,
          state: record ? record.state : ("new" as const),
          steps: steps.map((step) => ({
            title: step.title,
            text: step.text,
          })),
          openLink: buildTourSearch({ chapterId: chapter.id }),
        });
      }
      return { chapters };
    }),

    markChapter: os.markChapter.handler(async ({ input, context }) => {
      const user = context.user as RealUser;
      const chapter = tour.registry.get(
        canonicalChapterId({ chapterId: input.chapterId }),
      );
      if (!chapter) {
        throw new ORPCError("NOT_FOUND", {
          message: `Unknown tour chapter ${input.chapterId}`,
        });
      }
      const userId = user.id;
      if (input.action === "mute" || input.action === "unmute") {
        await tourStore.setMuted({
          db,
          userId,
          chapterId: chapter.id,
          muted: input.action === "mute",
        });
        return;
      }
      if (input.action === "later") {
        await tourStore.writeSnooze({
          db,
          userId,
          chapterId: chapter.id,
          until: snoozeUntil({ now: new Date() }),
        });
        return;
      }
      const access = input.level ? undefined : await accessFor({ user });
      const level = input.level ?? access?.get(chapter.id)?.level;
      if (!level) {
        throw new ORPCError("FORBIDDEN", {
          message: "This chapter is not available to you",
        });
      }
      await tourStore.writeSeen({
        db,
        userId,
        chapterId: chapter.id,
        version: chapter.version,
        level,
        state: input.action,
      });
    }),

    recordBaseline: os.recordBaseline.handler(async ({ input, context }) => {
      const userId = (context.user as RealUser).id;
      const chapters = input.usable.flatMap((entry) => {
        const chapter = tour.registry.get(
          canonicalChapterId({ chapterId: entry.chapterId }),
        );
        return chapter
          ? [
              {
                chapterId: chapter.id,
                version: chapter.version,
                level: entry.level,
              },
            ]
          : [];
      });
      await tourStore.writeBaseline({
        db,
        userId,
        fingerprint: input.fingerprint,
        chapters,
      });
    }),

    resetTour: os.resetTour.handler(async ({ context }) => {
      await tourStore.resetAll({
        db,
        userId: (context.user as RealUser).id,
      });
    }),
  });
};

export type TipsRouter = ReturnType<typeof createTipsRouter>;
