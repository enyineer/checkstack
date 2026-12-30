import { z } from "zod";
import { pluginIconSchema, ResourceIdSchema, StoredTextSchema } from "@checkstack/common";
import { JsonObjectSchema } from "./kind";
import { ProblemStorySchema, StoryTrendSchema } from "./story";

/**
 * - `open`: failing.
 * - `recovering`: healthy again, closes after the recovery time unless it fails again.
 * - `flapping`: it came back within the flap lookback after closing; quiet until stable.
 * - `closed`: over.
 */
export const ProblemStateSchema = z.enum(["open", "recovering", "flapping", "closed"]);
export type ProblemState = z.infer<typeof ProblemStateSchema>;

/** The states of a problem that is not over. */
export const ACTIVE_PROBLEM_STATES = ["open", "recovering", "flapping"] as const satisfies readonly ProblemState[];

export const ProblemSeveritySchema = z.enum(["info", "warning", "error", "critical"]);
export type ProblemSeverity = z.infer<typeof ProblemSeveritySchema>;

const SEVERITY_RANK: Record<ProblemSeverity, number> = {
  info: 0,
  warning: 1,
  error: 2,
  critical: 3,
};

/** Positive when `a` is more severe than `b`. */
export function compareSeverity({ a, b }: { a: ProblemSeverity; b: ProblemSeverity }): number {
  return SEVERITY_RANK[a] - SEVERITY_RANK[b];
}

/** Notification importance of a severity (`info` | `warning` | `critical`). */
export function severityImportance({
  severity,
}: {
  severity: ProblemSeverity;
}): "info" | "warning" | "critical" {
  if (severity === "critical") return "critical";
  if (severity === "info") return "info";
  return "warning";
}

/**
 * The messages the platform asks a kind to send. The platform decides WHEN
 * (flap and mute rules); the kind decides HOW (`notify` in its registration).
 *
 * - `opened`: a new problem (not muted at open).
 * - `escalated` / `deescalated`: the severity changed.
 * - `flapping`: it came back within the flap lookback; nothing more until it is stable.
 * - `recovered`: closed; sent only when the opening was sent.
 * - `still-open`: a mute that silenced the opening ended while the problem is still open.
 */
export const ProblemMessageSchema = z.enum([
  "opened",
  "escalated",
  "deescalated",
  "flapping",
  "recovered",
  "still-open",
]);
export type ProblemMessage = z.infer<typeof ProblemMessageSchema>;

/**
 * The `stage` of a problem message's notification: only `recovered` says that
 * something is over (also when the problem was closed without recovering).
 * `flapping` and `still-open` are news about a problem that is not over.
 */
export function problemMessageStage({
  message,
}: {
  message: ProblemMessage;
}): "opened" | "update" | "over" {
  if (message === "recovered") return "over";
  return message === "opened" ? "opened" : "update";
}


/** One entry of a problem's timeline. */
export const ProblemEventTypeSchema = z.enum([
  "opened",
  "failing",
  "recovering",
  "relapsed",
  "reopened",
  "escalated",
  "deescalated",
  "closed",
  "muted",
  "unmuted",
  "linked",
  "unlinked",
  "responder",
]);
export type ProblemEventType = z.infer<typeof ProblemEventTypeSchema>;

export const ProblemEventSchema = z.object({
  seq: z.number().int(),
  at: z.date(),
  type: ProblemEventTypeSchema,
  severity: ProblemSeveritySchema.nullable(),
  note: z.string().nullable(),
});

export const ProblemSummarySchema = z.object({
  id: z.string(),
  kindId: z.string(),
  kindLabel: z.string(),
  icon: pluginIconSchema,
  title: z.string(),
  summary: z.string().nullable(),
  severity: ProblemSeveritySchema,
  state: ProblemStateSchema,
  systemId: z.string().nullable(),
  environmentId: z.string().nullable(),
  openedAt: z.date(),
  /**
   * True when the condition was already present when Checkstack started
   * tracking it (e.g. a check that was failing before the upgrade): `openedAt`
   * is then when it was FIRST SEEN, and it really started earlier at an
   * unknown time. Absent on older payloads means false.
   */
  backfilled: z
    .boolean()
    .optional()
    .describe(
      "True when the condition already existed when Checkstack first saw it: openedAt is then the time it was first seen, not when it started (that is unknown and earlier). Say \"first seen\" instead of \"opened\" for such a problem.",
    ),
  lastBadAt: z.date(),
  /** When it started recovering (state `recovering`, or a flapping problem that is healthy now). */
  recoveringSince: z.date().nullable(),
  /** When it closes if nothing fails before (recovering or healthy-while-flapping). */
  closeAt: z.date().nullable(),
  closedAt: z.date().nullable(),
  /** How often it came back within the flap lookback. */
  flapCount: z.number().int(),
  flapStartedAt: z.date().nullable(),
  /** 1 for the first problem of this key, 2 for the next one, ... */
  occurrence: z.number().int(),
  /** The person who is handling it (set by a person or a plugin such as on-call), or null. */
  responderUserId: z.string().nullable().optional(),
  /** Display name of the responder, resolved at read time. */
  responderName: z.string().nullable().optional(),
  /**
   * How the problem developed since it opened (worse / same / better), from
   * its story; null when nothing measured can tell, or the kind sends no story.
   */
  trend: StoryTrendSchema.nullable().optional(),
  /**
   * The one-sentence "what is wrong" of the story the problem page leads with
   * (stored text, resolved by the reader); null when the kind sent no story.
   * Lists show it under the title so a row says what the issue is.
   */
  headline: StoredTextSchema.nullable().optional(),
  /** The permalink page path. */
  href: z.string(),
});
export type ProblemSummary = z.infer<typeof ProblemSummarySchema>;

export const ProblemLinkSchema = z.object({
  linkTypeId: z.string(),
  linkTypeLabel: z.string(),
  objectId: z.string(),
  label: z.string().nullable(),
  href: z.string().nullable(),
  createdAt: z.date(),
});

export const ProblemDetailSchema = ProblemSummarySchema.extend({
  key: JsonObjectSchema,
  evidenceAtOpen: JsonObjectSchema,
  evidenceAtClose: JsonObjectSchema.nullable(),
  evidenceLatest: JsonObjectSchema,
  /**
   * The story to show: the newest while the problem is not closed, the one
   * frozen at close afterwards. A problem without a stored story gets a default
   * one built from its title and summary (no findings, no ids).
   */
  story: ProblemStorySchema,
  /** The story when the problem opened (null: none was stored); `diffStories` compares it with `story`. */
  storyAtOpen: ProblemStorySchema.nullable(),
  /** True when `story` was sent by the kind (false: the default story). */
  hasStory: z.boolean(),
  recoveryMs: z.number().int(),
  flapLookbackMs: z.number().int(),
  stableMs: z.number().int(),
  /**
   * Set while the problem is silenced (maintenance, incident suppression).
   * `id` is empty when the caller may not read what silences it.
   */
  mutedBy: z.object({ kind: z.string(), id: z.string() }).nullable(),
  events: z.array(ProblemEventSchema),
  /** Earlier problems of the same key, newest first. */
  previousOccurrences: z.array(ProblemSummarySchema),
  /** Objects linked to the problem that the caller may read (incidents, ...). */
  links: z.array(ProblemLinkSchema),
  /** Whether the timeline was cut to the newest entries. */
  eventsTruncated: z.boolean(),
});
export type ProblemDetail = z.infer<typeof ProblemDetailSchema>;

export const ProblemKindInfoSchema = z.object({
  kindId: z.string(),
  ownerPluginId: z.string(),
  label: z.string(),
  description: z.string(),
  icon: pluginIconSchema,
  recoveryDefaultMs: z.number().int(),
  clear: z.enum(["edge", "quiet"]),
});
export type ProblemKindInfo = z.infer<typeof ProblemKindInfoSchema>;

const MAX_LIST_FILTER_IDS = 500;

export const ListProblemsInputSchema = z.object({
  states: z
    .array(ProblemStateSchema)
    .min(1)
    .max(4)
    .optional()
    .describe("States to include. Default: open, recovering and flapping."),
  kindIds: z
    .array(ResourceIdSchema)
    .max(100)
    .optional()
    .describe("Only these kinds (ids from the problem kinds list tool)."),
  systemIds: z
    .array(ResourceIdSchema)
    .max(MAX_LIST_FILTER_IDS)
    .optional()
    .describe("Only problems of these systems."),
  environmentId: ResourceIdSchema.nullable()
    .optional()
    .describe(
      "Environment filter. Omit for every environment; an id for that environment plus problems not tied to one; null for only problems not tied to an environment.",
    ),
  includeUnscoped: z
    .boolean()
    .optional()
    .describe("With an environmentId: also problems not tied to an environment (default true)."),
  since: z.coerce
    .date()
    .optional()
    .describe("Only problems still open at or closed after this time (RFC 3339)."),
  withoutSystem: z
    .boolean()
    .optional()
    .describe(
      "True: only problems that are not tied to any system (satellites, platform problems). Cannot be combined with systemIds.",
    ),
  search: z
    .string()
    .trim()
    .max(200)
    .optional()
    .describe("Only problems whose title contains this text (upper and lower case are the same)."),
  changedSince: z.coerce
    .date()
    .optional()
    .describe(
      "Only problems that changed at or after this time (RFC 3339). Changed means: it opened, it closed (recovered), its severity escalated, or it started flapping (it came back after closing) at or after this time. Combine with states to choose which states are listed (default: open, recovering and flapping, so add closed to include recoveries).",
    ),
  limit: z.number().int().min(1).max(200).default(50).describe("Page size."),
  offset: z.number().int().min(0).max(100_000).default(0).describe("Rows to skip."),
});
export type ListProblemsInput = z.output<typeof ListProblemsInputSchema>;

export const ProblemPageSchema = z.object({
  problems: z.array(ProblemSummarySchema),
  total: z.number().int(),
});
export type ProblemPage = z.infer<typeof ProblemPageSchema>;

const MAX_RECURRING_SYSTEMS = 500;

export const ListRecurringProblemsInputSchema = z.object({
  systemIds: z
    .array(ResourceIdSchema)
    .max(MAX_RECURRING_SYSTEMS)
    .optional()
    .describe("Only problems of these systems. Omit for every system the caller can read."),
  days: z.number().int().min(1).max(30).describe("Look back this many days (1 to 30)."),
  minOpens: z
    .number()
    .int()
    .min(1)
    .max(1000)
    .describe("A problem key is listed when it opened at least this many times in the window."),
});
export type ListRecurringProblemsInput = z.infer<typeof ListRecurringProblemsInputSchema>;

export const RecurringProblemSchema = z.object({
  /** Stable id of the problem key: the kind id and the key, e.g. `healthcheck.failing:<id>`. */
  key: z.string(),
  /** Title of the most recent problem of this key. */
  title: z.string(),
  /** How many times this key opened a problem in the window. */
  opens: z.number().int(),
  /** When the most recent one opened (ISO). */
  lastOpenedAt: z.string(),
  /** Permalink page of the most recent problem of this key. */
  href: z.string(),
});
export type RecurringProblem = z.infer<typeof RecurringProblemSchema>;

export const ListRecurringProblemsOutputSchema = z.object({
  items: z.array(RecurringProblemSchema),
});
export type ListRecurringProblemsOutput = z.infer<typeof ListRecurringProblemsOutputSchema>;

export const ProblemCountsSchema = z.object({
  open: z.number().int(),
  recovering: z.number().int(),
  flapping: z.number().int(),
  total: z.number().int(),
});
export type ProblemCounts = z.infer<typeof ProblemCountsSchema>;

/** Input of `setProblemResponder`. */
export const SetProblemResponderInputSchema = z.object({
  id: ResourceIdSchema.describe("The problem id."),
  userId: ResourceIdSchema.nullable().describe("The user who handles the problem, or null to clear it."),
  onlyIfUnset: z
    .boolean()
    .optional()
    .describe("Only set the responder when the problem has none (never overwrites a person's choice)."),
});
export type SetProblemResponderInput = z.infer<typeof SetProblemResponderInputSchema>;

export const SetProblemResponderOutputSchema = z.object({
  /** `unchanged`: the responder was already that user, or `onlyIfUnset` found one. */
  status: z.enum(["set", "cleared", "unchanged"]),
  responderUserId: z.string().nullable(),
});
export type SetProblemResponderOutput = z.infer<typeof SetProblemResponderOutputSchema>;

/** How many problems one call of `listActiveProblems` returns at most. */
export const ACTIVE_PROBLEMS_PAGE = 500;

/** One problem that is not closed, as paging needs it (service only). */
export const ActiveProblemSchema = z.object({
  id: z.string(),
  kindId: z.string(),
  systemId: z.string().nullable(),
  title: z.string(),
  severity: ProblemSeveritySchema,
  /** Silenced right now: nobody is told about it until that ends. */
  muted: z.boolean(),
  /**
   * Counts the times it started: a problem that came back after it closed has
   * a higher number than before, one that merely goes on keeps it.
   */
  episode: z.number().int(),
  /** When it last started, came back, or stopped being silenced. */
  noticedAt: z.date(),
  lastBadAt: z.date(),
  /** It passed again and closes soon unless it fails again. */
  recovering: z.boolean(),
  /** When its severity last rose, or null. */
  escalatedAt: z.date().nullable(),
  /**
   * When a person (not a plugin) chose the responder it has now, or null: a
   * person knows about the problem.
   */
  takenAt: z.date().nullable(),
});
export type ActiveProblem = z.infer<typeof ActiveProblemSchema>;

export const ListActiveProblemsInputSchema = z.object({
  problemIds: z
    .array(ResourceIdSchema)
    .max(ACTIVE_PROBLEMS_PAGE)
    .optional()
    .describe("Only these problems; one that closed or was deleted is missing from the answer."),
  afterId: ResourceIdSchema.optional().describe(
    "Without problemIds: continue a list after this problem id.",
  ),
});
