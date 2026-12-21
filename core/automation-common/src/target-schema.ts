import { z } from "zod";

/**
 * Targets for outcome triggers and outcome conditions.
 *
 * A target names WHICH systems an outcome is about, by id, along four
 * dimensions. Nothing is materialised: the backend resolves a target to a set
 * of systems at dispatch time (and in `previewTarget`) through the target
 * providers a plugin registers (`automationTargetProviderExtensionPoint`).
 *
 * Resolution semantics (see `resolveTarget` in automation-backend):
 *
 *   - `systems`, `groups` and `teams` are a UNION (include set).
 *   - `environments` is a SCOPE: alone it selects the systems linked to the
 *     environments, together with another dimension it intersects.
 *   - `exclude` subtracts systems; `exclude.environments` drops environment
 *     slices from instance matching.
 */

/** Most ids one dimension of a target may list. */
export const TARGET_IDS_MAX = 200;

/** Longest id a target may reference. */
const TARGET_ID_MAX_LENGTH = 200;

/**
 * The four dimensions the catalog contributes under their historical short ids.
 * They are persisted in every stored target, so they stay as written; every
 * other dimension is a plugin-contributed registry entry whose id is qualified
 * (`<pluginId>.<id>`) and whose ids live under `extra` in a target.
 */
export const BUILTIN_TARGET_DIMENSIONS = [
  "systems",
  "groups",
  "environments",
  "teams",
] as const;

export type BuiltinTargetDimension = (typeof BUILTIN_TARGET_DIMENSIONS)[number];

/**
 * The id of a target dimension: one of {@link BUILTIN_TARGET_DIMENSIONS}, or a
 * qualified id a plugin registered with `automationTargetProviderExtensionPoint`.
 */
export const TargetDimensionSchema = z
  .string()
  .min(1)
  .max(100)
  .describe(
    "How a target selects systems: by system, group, environment or owning team, or by a dimension a plugin contributes (qualified id).",
  );

export type TargetDimension = string;

/** Every built-in target dimension, in display order. */
export const TARGET_DIMENSIONS: ReadonlyArray<BuiltinTargetDimension> =
  BUILTIN_TARGET_DIMENSIONS;

/** True for one of the four built-in dimension ids. */
export function isBuiltinTargetDimension(
  dimension: string,
): dimension is BuiltinTargetDimension {
  return (BUILTIN_TARGET_DIMENSIONS as readonly string[]).includes(dimension);
}

const TargetIdListSchema = z
  .array(z.string().min(1).max(TARGET_ID_MAX_LENGTH))
  .max(TARGET_IDS_MAX);

/** One id list per dimension. Shared by the include part and `exclude`. */
export const TargetSelectionSchema = z.object({
  systems: TargetIdListSchema.optional().describe(
    "System ids, as listed by searchTargetOptions with dimension systems.",
  ),
  groups: TargetIdListSchema.optional().describe(
    "Group ids; every member system is included.",
  ),
  environments: TargetIdListSchema.optional().describe(
    "Environment ids. A scope: alone it selects the systems linked to these environments, with another dimension it narrows that selection.",
  ),
  teams: TargetIdListSchema.optional().describe(
    "Team ids; the systems a team owns or edits (directly or through a group) are included.",
  ),
  extra: z
    .record(TargetDimensionSchema, TargetIdListSchema)
    .optional()
    .describe(
      "Ids of plugin-contributed dimensions, keyed by the dimension's qualified id (for example oncall.schedules). Every extra dimension is a union, like systems and groups.",
    ),
});

export type TargetSelection = z.infer<typeof TargetSelectionSchema>;

/** The ids a selection lists for one dimension (built-in or `extra`). */
export function selectionIds({
  selection,
  dimension,
}: {
  selection: TargetSelection | undefined;
  dimension: TargetDimension;
}): string[] {
  if (!selection) return [];
  return (
    (isBuiltinTargetDimension(dimension)
      ? selection[dimension]
      : selection.extra?.[dimension]) ?? []
  );
}

/** The dimensions a selection lists at least one id for, built-ins first. */
export function selectionDimensions(
  selection: TargetSelection | undefined,
): TargetDimension[] {
  if (!selection) return [];
  return [
    ...TARGET_DIMENSIONS.filter(
      (dimension) => (selection[dimension]?.length ?? 0) > 0,
    ),
    ...Object.entries(selection.extra ?? {})
      .filter(([, ids]) => ids.length > 0)
      .map(([dimension]) => dimension),
  ];
}

/** True when a selection lists at least one id in any dimension. */
export function hasAnyTargetId(selection: TargetSelection | undefined): boolean {
  return selectionDimensions(selection).length > 0;
}

/** The editor's name for a `{ subject: true }` target. */
export const SUBJECT_TARGET_LABEL = "This run's system";

/** Include dimensions a `{ subject: true }` target may NOT list (environments stay a scope). */
export const SUBJECT_EXCLUSIVE_DIMENSIONS: ReadonlyArray<BuiltinTargetDimension> = [
  "systems",
  "groups",
  "teams",
];

export const SUBJECT_TARGET_MIXED_MESSAGE =
  "A target on this run's system cannot also list systems, groups or teams. Keep subject: true (optionally with environments and exclude), or remove subject and list the systems.";

/**
 * The systems an outcome trigger or condition is about. At least one include
 * dimension must list an id, or `subject: true` selects the run's own
 * systems; `exclude` alone selects nothing.
 *
 * `subject: true` ("This run's system") is resolved per run from the run's
 * subject (the system the trigger was about). It combines with `exclude` and
 * with `environments` (a scope), not with systems, groups or teams. It is
 * valid in outcome CONDITIONS (and `wait_until`), never on a trigger: a
 * trigger decides what the run is about, so it has no run to refer to yet.
 */
export const TargetSchema = TargetSelectionSchema.extend({
  subject: z
    .literal(true)
    .optional()
    .describe(
      "This run's system: the systems the run is about (the system the outcome trigger fired for, or the trigger's system). Resolved per run. Conditions only, not triggers. Combine with exclude, and with environments to narrow to environment slices.",
    ),
  exclude: TargetSelectionSchema.optional().describe(
    "Ids to leave out. Excluded systems never match; excluded environments drop those environment slices.",
  ),
})
  .refine((target) => hasAnyTargetId(target) || target.subject === true, {
    message:
      "A target needs this run's system (subject: true), or at least one system, group, environment or team to include",
  })
  .refine(
    (target) =>
      target.subject !== true ||
      (SUBJECT_EXCLUSIVE_DIMENSIONS.every(
        (dimension) => (target[dimension]?.length ?? 0) === 0,
      ) &&
        selectionDimensions(target).every((dimension) =>
          dimension === "environments" ? true : false,
        )),
    { message: SUBJECT_TARGET_MIXED_MESSAGE, path: ["subject"] },
  );

export type Target = z.infer<typeof TargetSchema>;

/** True when a target is "This run's system" (`subject: true`). */
export function isSubjectTarget(
  target: { subject?: boolean } | undefined,
): boolean {
  return target?.subject === true;
}

/**
 * When an outcome trigger with a multi-system target fires:
 *
 *   - `each`: on every member's own edge (the run is about that member).
 *   - `first`: when the number of holding members goes from 0 to at least 1.
 *   - `all`: when every readable member holds.
 */
export const TriggerBehaviorSchema = z
  .enum(["each", "first", "all"])
  .describe(
    "each fires for every member that changes; first fires when the first member starts holding; all fires when every member holds.",
  );

export type TriggerBehavior = z.infer<typeof TriggerBehaviorSchema>;

/**
 * How an outcome condition over a multi-system target passes: `any` when at
 * least one readable member holds, `all` when every readable member holds (an
 * empty target fails).
 */
export const ConditionMatchSchema = z
  .enum(["any", "all"])
  .describe(
    "any passes when at least one targeted system holds; all passes only when every targeted system holds.",
  );

export type ConditionMatch = z.infer<typeof ConditionMatchSchema>;

// ─── Discovery wire shapes (searchTargetOptions / previewTarget) ─────────

const TARGET_QUERY_MAX = 200;
/** Most options one `searchTargetOptions` call returns. */
export const TARGET_OPTIONS_LIMIT_MAX = 50;

/** Most ids `searchTargetOptions` looks up by id in one call. */
export const TARGET_LOOKUP_IDS_MAX = 200;
/** Most resolved systems one `previewTarget` call lists by name. */
export const TARGET_PREVIEW_SYSTEMS_MAX = 200;

export const TargetOptionSchema = z.object({
  id: z.string(),
  name: z.string(),
});

export type TargetOption = z.infer<typeof TargetOptionSchema>;

export const SearchTargetOptionsInputSchema = z.object({
  dimension: TargetDimensionSchema,
  query: z
    .string()
    .max(TARGET_QUERY_MAX)
    .default("")
    .describe("Text to match against names; empty lists the first options."),
  limit: z
    .number()
    .int()
    .min(1)
    .max(TARGET_OPTIONS_LIMIT_MAX)
    .default(20)
    .describe("Most options to return."),
  ids: z
    .array(z.string().min(1).max(TARGET_ID_MAX_LENGTH))
    .max(TARGET_LOOKUP_IDS_MAX)
    .optional()
    .describe(
      "Look these ids up by id instead of searching (query and limit are ignored). Ids you cannot read or that do not exist are left out.",
    ),
});

export const SearchTargetOptionsResultSchema = z.object({
  dimension: TargetDimensionSchema,
  available: z
    .boolean()
    .describe("False when no plugin on this instance provides this dimension."),
  message: z
    .string()
    .optional()
    .describe("Why the result is empty, when it is not just a missing match."),
  options: z.array(TargetOptionSchema),
});

export type SearchTargetOptionsResult = z.infer<
  typeof SearchTargetOptionsResultSchema
>;

export const PreviewTargetInputSchema = z.object({
  target: TargetSchema,
  subjectSystems: z
    .array(z.string().min(1).max(TARGET_ID_MAX_LENGTH))
    .max(TARGET_IDS_MAX)
    .optional()
    .describe(
      "For a subject: true target: the systems of an example run to resolve it against (e.g. the run picked as example data). Without it a subject target previews as 'resolved when the automation runs'.",
    ),
  outcomeId: z
    .string()
    .min(1)
    .max(TARGET_ID_MAX_LENGTH)
    .optional()
    .describe(
      "Outcome the target is for. When set, only the dimensions the outcome supports are accepted and the matching instances are counted.",
    ),
});

export type PreviewTargetInput = z.infer<typeof PreviewTargetInputSchema>;

/** The role a dimension plays in a target. */
export const TargetDimensionRoleSchema = z.enum(["include", "scope", "exclude"]);

export type TargetDimensionRole = z.infer<typeof TargetDimensionRoleSchema>;

export const TargetDimensionExplanationSchema = z.object({
  dimension: TargetDimensionSchema,
  role: TargetDimensionRoleSchema,
  ids: z.array(z.string()),
  systemCount: z
    .number()
    .int()
    .describe("Systems this part selects (include / scope) or removes (exclude)."),
  unknownIds: z
    .array(z.string())
    .describe("Ids no provider recognized (deleted, mistyped, or not visible)."),
  summary: z.string().describe("One sentence describing this part."),
  names: z
    .array(TargetOptionSchema)
    .optional()
    .describe("Names of the listed ids you can see (others are left out)."),
});

export const TargetIssueSchema = z.object({
  path: z.array(z.union([z.string(), z.number()])),
  message: z.string(),
});

export type TargetIssue = z.infer<typeof TargetIssueSchema>;

export const PreviewTargetResultSchema = z.object({
  available: z
    .boolean()
    .describe("False when no target provider is registered on this instance."),
  message: z.string().optional(),
  systems: z
    .array(TargetOptionSchema)
    .describe(
      `Matching systems you can see, by name (at most ${TARGET_PREVIEW_SYSTEMS_MAX}).`,
    ),
  systemCount: z.number().int().describe("Matching systems you can see."),
  truncated: z
    .boolean()
    .describe("True when systemCount is larger than the systems listed."),
  hiddenCount: z
    .number()
    .int()
    .describe("Matching systems you cannot see. They never count for a run."),
  instanceCount: z
    .number()
    .int()
    .optional()
    .describe("Instances of the outcome's entity in the target, when outcomeId is set."),
  dimensions: z.array(TargetDimensionExplanationSchema),
  environmentScope: z
    .object({
      include: z.array(z.string()).optional(),
      exclude: z.array(z.string()),
    })
    .describe(
      "Environment slices instance matching is limited to (include absent = every environment).",
    ),
  issues: z
    .array(TargetIssueSchema)
    .describe("Problems that make the target invalid for saving, each with a path."),
  subject: z
    .object({
      resolved: z
        .boolean()
        .describe(
          "True when an example run's systems were given; false when the target resolves only when the automation runs.",
        ),
      summary: z.string().describe("One sentence describing this run's system."),
    })
    .optional()
    .describe("Set for a subject: true target."),
});

export type PreviewTargetResult = z.infer<typeof PreviewTargetResultSchema>;

// ─── Target membership changes ────────────────────────────────────────────

/**
 * Most ids one membership-change notification may carry. A larger change is
 * reported in several notifications.
 */
export const TARGET_MEMBERSHIP_CHANGE_IDS_MAX = 500;

/**
 * "Who is in these target ids changed": emitted by the plugin that provides a
 * target dimension whenever the systems an id selects change, e.g. a system
 * joined or left a group (`dimension: "groups", ids: [groupId]`), a system was
 * linked to or unlinked from an environment (`"environments"`), a team's
 * owner/editor grants changed (`"teams"`), or a system was created or deleted
 * (`"systems"`). Automation re-evaluates the `first` / `all` outcome triggers
 * so their latches never stay stale until the next member change.
 *
 * Providers report it through the target-provider extension point's
 * `membershipChanged`; it travels cluster-wide on a work-queue hook, so each
 * change is evaluated once.
 */
export const TargetMembershipChangedSchema = z.object({
  dimension: TargetDimensionSchema,
  ids: z
    .array(z.string().min(1).max(TARGET_ID_MAX_LENGTH))
    .min(1)
    .max(TARGET_MEMBERSHIP_CHANGE_IDS_MAX)
    .describe("The ids of the dimension whose member systems changed."),
  occurredAt: z.string().optional().describe("ISO timestamp of the change."),
});

export type TargetMembershipChanged = z.infer<
  typeof TargetMembershipChangedSchema
>;
