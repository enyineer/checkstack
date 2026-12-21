import { proc } from "@checkstack/common";
import { z } from "zod";
import { TourChapterIdSchema, TourLevelSchema } from "./tour";

export const TourChapterStateSchema = z.enum(["offered", "seen", "done"]);

export const TourProgressSchema = z.object({
  chapterId: TourChapterIdSchema,
  state: TourChapterStateSchema,
  seenVersion: z.number().int().nonnegative(),
  usableLevel: TourLevelSchema.nullable(),
  snoozedUntil: z.date().nullable(),
});
export type TourProgress = z.infer<typeof TourProgressSchema>;

export const TourStepSummarySchema = z.object({
  title: z.string(),
  text: z.string(),
});

export const TourChapterSummarySchema = z.object({
  id: TourChapterIdSchema,
  pluginId: z.string(),
  title: z.string(),
  promise: z.string(),
  version: z.number().int(),
  level: TourLevelSchema.describe(
    "The highest level the caller can use in this chapter.",
  ),
  state: z
    .enum(["new", "offered", "seen", "done"])
    .describe("`new` means the caller has never been offered this chapter."),
  steps: z.array(TourStepSummarySchema),
  openLink: z
    .string()
    .describe(
      "Relative link that opens the tour panel at this chapter on whatever page the user is on. Give it to the user as a markdown link.",
    ),
});

/**
 * Welcome tour procedures. Everything is scoped to the caller: there is no
 * cross-user read or admin surface. Personal state, so `access: []` is
 * deliberate (no capability, nothing to grant); which chapters a person may see
 * is decided by the chapters' own contract gates, team grants included.
 */
export const tourContract = {
  getMyTour: proc({
    docs: {
      summary: "Read the caller's guided-tour state (welcome answered, progress)",
      description:
        "Bootstrap read for the in-app tour panel. It returns the signed-in user's own tour state only.",
    },
    ai: {
      exclude:
        "UI bootstrap read for the tour panel; the assistant uses tour.listMyChapters, which also resolves the caller's access.",
    },
    operationType: "query",
    userType: "user",
    access: [],
  }).output(
    z.object({
      baselineTaken: z
        .boolean()
        .describe("True once the welcome card was answered."),
      fingerprint: z.string().nullable(),
      progress: z.array(TourProgressSchema),
    }),
  ),

  listMyChapters: proc({
    ai: {
      title: "List my tour chapters",
      effect: "read",
      name: "tour.listMyChapters",
      description:
        "List the welcome-tour chapters the current user can use, in the words for their access level, with their progress. Use it when someone asks what they can do, where something lives or how a feature works, then give them the openLink so the tour panel opens at that chapter. Includes access that comes from team roles.",
    },
    userType: "user",
    access: [],
  }).output(z.object({ chapters: z.array(TourChapterSummarySchema) })),

  markChapter: proc({
    ai: {
      title: "Mark tour chapter",
      effect: "mutate",
      name: "tour.markChapter",
      description:
        "Record the current user's progress on a tour chapter: seen, done, later (snooze a few days) or mute (never prompt again). Find ids with {{tool:tour.listMyChapters}}. Only changes the caller's own progress.",
    },
    userType: "user",
    access: [],
  })
    .input(
      z.object({
        chapterId: TourChapterIdSchema,
        action: z.enum(["seen", "done", "later", "mute", "unmute"]),
        level: TourLevelSchema.optional().describe(
          "The level the user can use now. Omit to let the server work it out.",
        ),
      }),
    )
    .output(z.void()),

  recordBaseline: proc({
    docs: {
      summary: "Record the caller's welcome-tour baseline",
      description:
        "Stores which tour chapters the browser resolved as usable when the welcome card was answered. Only the signed-in user's own state changes.",
      idempotent: true,
    },
    ai: {
      exclude:
        "Writes the caller's welcome baseline from what the browser resolved; it is UI bookkeeping, not an action an assistant takes.",
    },
    operationType: "mutation",
    userType: "user",
    access: [],
  })
    .input(
      z.object({
        fingerprint: z.string().max(64),
        usable: z
          .array(
            z.object({ chapterId: TourChapterIdSchema, level: TourLevelSchema }),
          )
          .max(200),
      }),
    )
    .output(z.void()),

  resetTour: proc({
    ai: {
      title: "Reset welcome tour",
      effect: "mutate",
      name: "tour.resetTour",
      description:
        "Restart the welcome tour for the current user: clear their progress so the welcome card and all chapters show again.",
    },
    userType: "user",
    access: [],
  }).output(z.void()),
};
