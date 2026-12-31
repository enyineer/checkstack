import { z } from "zod";
import { ResourceIdSchema } from "@checkstack/common";
import { hmToMinutes, isValidTimeZone, parseLocalDate } from "./time";
import {
  AlertMinSeveritySchema,
  AlertProblemKindIdsSchema,
  PolicyAlertFilterSchema,
} from "./alert-filter";

// =============================================================================
// Building blocks
// =============================================================================

/** `HH:MM`, 24 hour clock, local to the schedule's time zone. */
export const TimeOfDaySchema = z
  .string()
  .max(5)
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use the 24 hour format HH:MM")
  .describe("Time of day as HH:MM (24 hour), in the schedule's time zone.");

/** `YYYY-MM-DD`, local to the schedule's time zone. */
export const LocalDateSchema = z
  .string()
  .max(10)
  .refine(
    (value) => {
      try {
        parseLocalDate({ value });
        return true;
      } catch {
        return false;
      }
    },
    { message: "Use a real calendar date as YYYY-MM-DD" },
  )
  .describe("Calendar date as YYYY-MM-DD, in the schedule's time zone.");

export const TimeZoneSchema = z
  .string()
  .min(1)
  .max(64)
  .refine((timeZone) => isValidTimeZone({ timeZone }), {
    message: "Unknown time zone. Use an IANA name such as Europe/Berlin.",
  })
  .describe("IANA time zone name, for example Europe/Berlin or UTC.");

export const RotationUnitSchema = z.enum(["hours", "days", "weeks"]);
export type RotationUnit = z.infer<typeof RotationUnitSchema>;

export const ROTATION_UNIT_LABELS: Record<RotationUnit, string> = {
  hours: "hours",
  days: "days",
  weeks: "weeks",
};

/**
 * A weekly window in which a layer is active, for example weekdays 09:00 to
 * 17:00. `days` are ISO weekdays (1 = Monday ... 7 = Sunday). An `end` at or
 * before `start` runs past midnight into the next day.
 */
export const RestrictionSchema = z.object({
  days: z
    .array(z.number().int().min(1).max(7))
    .min(1)
    .max(7)
    .describe("ISO weekdays the window starts on (1 = Monday ... 7 = Sunday)."),
  start: TimeOfDaySchema,
  end: TimeOfDaySchema,
});
export type Restriction = z.infer<typeof RestrictionSchema>;

/** Most layers, participants and restrictions one schedule may carry. */
export const ONCALL_LIMITS = {
  layers: 20,
  participants: 100,
  restrictions: 14,
  overrides: 500,
  levels: 20,
  targetsPerLevel: 20,
  attachments: 500,
} as const;

// =============================================================================
// Schedules
// =============================================================================

/**
 * Qualified id (`<pluginId>.<id>`) of the schedule provider Checkstack ships
 * for the schedules it runs itself. Stored on every native schedule.
 */
export const NATIVE_SCHEDULE_PROVIDER_ID = "oncall.native";

export const ScheduleProviderIdSchema = z
  .string()
  .min(1)
  .max(200)
  .describe(
    `Qualified id of the schedule provider: "${NATIVE_SCHEDULE_PROVIDER_ID}" for a Checkstack schedule, or "<pluginId>.<id>" of an external provider.`,
  );

/** The fields a layer is created or replaced with. */
export const LayerInputSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1)
      .max(100)
      .describe("Layer name, for example Primary."),
    startDate: LocalDateSchema.describe("First day of the rotation."),
    handoffTime: TimeOfDaySchema.describe(
      "Time of day the rotation hands over.",
    ),
    rotationLength: z
      .number()
      .int()
      .min(1)
      .max(1000)
      .describe("How many units one participant stays on call."),
    rotationUnit: RotationUnitSchema,
    simultaneous: z
      .boolean()
      .describe(
        "When true, every participant is on call at the same time and nobody rotates.",
      ),
    participants: z
      .array(ResourceIdSchema)
      .max(ONCALL_LIMITS.participants)
      .describe("User ids in rotation order."),
    restrictions: z
      .array(RestrictionSchema)
      .max(ONCALL_LIMITS.restrictions)
      .describe("Windows the layer is limited to. Empty means always."),
  })
  .refine(
    ({ restrictions }) =>
      restrictions.every(
        (r) =>
          hmToMinutes({ value: r.start }) !== hmToMinutes({ value: r.end }),
      ),
    {
      message: "A restriction must not start and end at the same time",
      path: ["restrictions"],
    },
  );
export type LayerInput = z.infer<typeof LayerInputSchema>;

export const LayerSchema = z.object({
  id: ResourceIdSchema,
  scheduleId: ResourceIdSchema,
  /** 0 is the highest priority: it wins wherever it has coverage. */
  position: z.number().int().min(0).max(ONCALL_LIMITS.layers),
  name: z.string().max(100),
  startDate: LocalDateSchema,
  handoffTime: TimeOfDaySchema,
  rotationLength: z.number().int().min(1).max(1000),
  rotationUnit: RotationUnitSchema,
  simultaneous: z.boolean(),
  participants: z.array(ResourceIdSchema).max(ONCALL_LIMITS.participants),
  restrictions: z.array(RestrictionSchema).max(ONCALL_LIMITS.restrictions),
});
export type Layer = z.infer<typeof LayerSchema>;

export const OverrideSchema = z.object({
  id: ResourceIdSchema,
  scheduleId: ResourceIdSchema,
  userId: ResourceIdSchema,
  start: z.date(),
  end: z.date(),
  createdAt: z.date(),
});
export type ScheduleOverride = z.infer<typeof OverrideSchema>;

export const ScheduleSchema = z.object({
  id: ResourceIdSchema,
  name: z.string().max(100),
  description: z.string().max(1000).nullable(),
  timeZone: z.string().max(64),
  providerId: ScheduleProviderIdSchema,
  /** Id of the integration connection holding the provider credentials. */
  providerConfigRef: z.string().max(200).nullable(),
  externalScheduleId: z.string().max(200).nullable(),
  createdAt: z.date(),
  updatedAt: z.date(),
});
export type Schedule = z.infer<typeof ScheduleSchema>;

export const ScheduleSummarySchema = ScheduleSchema.extend({
  layerCount: z.number().int().min(0),
});
export type ScheduleSummary = z.infer<typeof ScheduleSummarySchema>;

/** A person on call: a Checkstack user, or a provider user with no match yet. */
export const OnCallUserSchema = z.object({
  /** Checkstack user id; null for an external user that is not mapped yet. */
  userId: ResourceIdSchema.nullable(),
  name: z.string().max(200).nullable(),
});
export type OnCallUser = z.infer<typeof OnCallUserSchema>;

export const ScheduleDetailSchema = ScheduleSchema.extend({
  layers: z.array(LayerSchema).max(ONCALL_LIMITS.layers),
  /** Overrides that have not ended yet, soonest first. */
  overrides: z.array(OverrideSchema).max(ONCALL_LIMITS.overrides),
  /** Names of every user the layers and overrides refer to. */
  people: z.array(OnCallUserSchema).max(1000),
});
export type ScheduleDetail = z.infer<typeof ScheduleDetailSchema>;

export const CreateScheduleInputSchema = z.object({
  name: z.string().trim().min(1).max(100),
  description: z.string().trim().max(1000).optional(),
  timeZone: TimeZoneSchema,
  /** Owning team: required unless the caller holds the global manage rule. */
  teamId: ResourceIdSchema.optional(),
  providerId: ScheduleProviderIdSchema.default(NATIVE_SCHEDULE_PROVIDER_ID),
  providerConfigRef: z.string().max(200).optional(),
  externalScheduleId: z.string().max(200).optional(),
  layers: z.array(LayerInputSchema).max(ONCALL_LIMITS.layers).default([]),
});
export type CreateScheduleInput = z.input<typeof CreateScheduleInputSchema>;

export const UpdateScheduleInputSchema = z.object({
  id: ResourceIdSchema,
  name: z.string().trim().min(1).max(100).optional(),
  description: z.string().trim().max(1000).nullable().optional(),
  timeZone: TimeZoneSchema.optional(),
  /**
   * Move a mirrored schedule to another external provider (send the new
   * `providerConfigRef` and `externalScheduleId` with it). A schedule cannot
   * switch between "built here" and mirrored: its layers and overrides would
   * be lost silently.
   */
  providerId: z.string().min(1).max(100).optional(),
  providerConfigRef: z.string().max(200).nullable().optional(),
  externalScheduleId: z.string().max(200).nullable().optional(),
  /** Replaces every layer, in priority order (first = highest). Omit to keep them. */
  layers: z.array(LayerInputSchema).max(ONCALL_LIMITS.layers).optional(),
});
export type UpdateScheduleInput = z.input<typeof UpdateScheduleInputSchema>;

export const AddOverrideInputSchema = z
  .object({
    scheduleId: ResourceIdSchema,
    userId: ResourceIdSchema,
    start: z.date(),
    end: z.date(),
  })
  .refine(({ start, end }) => end > start, {
    message: "The override must end after it starts",
    path: ["end"],
  });
export type AddOverrideInput = z.input<typeof AddOverrideInputSchema>;

// =============================================================================
// Shifts and who is on call
// =============================================================================

export const ShiftSchema = z.object({
  user: OnCallUserSchema,
  start: z.date(),
  end: z.date(),
});
export type Shift = z.infer<typeof ShiftSchema>;

export const ListShiftsInputSchema = z
  .object({
    scheduleId: ResourceIdSchema,
    from: z.date(),
    to: z.date(),
  })
  .refine(({ from, to }) => to > from, {
    message: "`to` must be after `from`",
    path: ["to"],
  })
  .refine(({ from, to }) => to.getTime() - from.getTime() <= 62 * 86_400_000, {
    message: "Ask for at most 62 days at a time",
    path: ["to"],
  });
export type ListShiftsInput = z.input<typeof ListShiftsInputSchema>;

export const ListShiftsOutputSchema = z.object({
  /** The result: overrides over layers, one shift per person per stretch. */
  final: z.array(ShiftSchema).max(5000),
  /** Per layer, highest priority first. Empty for an external schedule. */
  layers: z
    .array(
      z.object({
        layerId: ResourceIdSchema,
        name: z.string().max(100),
        shifts: z.array(ShiftSchema).max(5000),
      }),
    )
    .max(ONCALL_LIMITS.layers),
});
export type ListShiftsOutput = z.infer<typeof ListShiftsOutputSchema>;

export const MyShiftsInputSchema = z
  .object({ from: z.date(), to: z.date() })
  .refine(({ from, to }) => to > from, {
    message: "`to` must be after `from`",
    path: ["to"],
  })
  .refine(({ from, to }) => to.getTime() - from.getTime() <= 62 * 86_400_000, {
    message: "Ask for at most 62 days at a time",
    path: ["to"],
  });

export const MyShiftSchema = z.object({
  scheduleId: ResourceIdSchema,
  scheduleName: z.string().max(100),
  start: z.date(),
  end: z.date(),
});
export type MyShift = z.infer<typeof MyShiftSchema>;

// =============================================================================
// Escalation policies
// =============================================================================

export const EscalationTargetKindSchema = z.enum(["schedule", "user", "team"]);
export type EscalationTargetKind = z.infer<typeof EscalationTargetKindSchema>;

export const EscalationTargetSchema = z.object({
  kind: EscalationTargetKindSchema,
  /** Schedule id, user id or team id, by `kind`. */
  id: ResourceIdSchema,
});
export type EscalationTarget = z.infer<typeof EscalationTargetSchema>;

export const EscalationLevelInputSchema = z.object({
  /** Minutes to wait for an acknowledgement before the next level. */
  timeoutMinutes: z.number().int().min(1).max(1440),
  targets: z
    .array(EscalationTargetSchema)
    .min(1)
    .max(ONCALL_LIMITS.targetsPerLevel),
  /** Voice call flow to use for this level (a reference; voice owns flows). */
  callFlowId: z.string().min(1).max(100).nullable().default(null),
});
export type EscalationLevelInput = z.input<typeof EscalationLevelInputSchema>;

export const EscalationLevelSchema = z.object({
  id: ResourceIdSchema,
  position: z.number().int().min(0).max(ONCALL_LIMITS.levels),
  timeoutMinutes: z.number().int().min(1).max(1440),
  targets: z.array(EscalationTargetSchema).max(ONCALL_LIMITS.targetsPerLevel),
  callFlowId: z.string().max(100).nullable(),
});
export type EscalationLevel = z.infer<typeof EscalationLevelSchema>;

export const EscalationPolicySchema = z.object({
  id: ResourceIdSchema,
  name: z.string().max(100),
  description: z.string().max(1000).nullable(),
  /** How many times the whole chain repeats when nobody acknowledges. */
  repeatCount: z.number().int().min(0).max(10),
  levels: z.array(EscalationLevelSchema).max(ONCALL_LIMITS.levels),
  ...PolicyAlertFilterSchema.shape,
  createdAt: z.date(),
  updatedAt: z.date(),
});
export type EscalationPolicy = z.infer<typeof EscalationPolicySchema>;

/** One policy plus the display names of the people its levels reach. */
export const EscalationPolicyDetailSchema = EscalationPolicySchema.extend({
  /** Every `person` target, resolved on the server; name is null for a deleted user. */
  people: z.array(OnCallUserSchema).max(1000),
});
export type EscalationPolicyDetail = z.infer<
  typeof EscalationPolicyDetailSchema
>;

const ALERT_MIN_SEVERITY_DESCRIPTION =
  'The lowest problem severity that alerts somebody: "info" every problem, "warning" warning and critical ones, "error" critical ones only. A problem below it stays a normal notification and alerts when it rises. Alerts raised by a person or an automation are not filtered.';

const ALERT_KINDS_DESCRIPTION =
  "The problem kind ids that alert somebody, or null for all kinds (also kinds installed later).";

export const CreateEscalationPolicyInputSchema = z.object({
  name: z.string().trim().min(1).max(100),
  description: z.string().trim().max(1000).optional(),
  repeatCount: z.number().int().min(0).max(10).default(0),
  levels: z.array(EscalationLevelInputSchema).min(1).max(ONCALL_LIMITS.levels),
  minSeverity: AlertMinSeveritySchema.default("info").describe(
    ALERT_MIN_SEVERITY_DESCRIPTION,
  ),
  problemKindIds: AlertProblemKindIdsSchema.nullable()
    .default(null)
    .describe(ALERT_KINDS_DESCRIPTION),
  teamId: ResourceIdSchema.optional(),
});
export type CreateEscalationPolicyInput = z.input<
  typeof CreateEscalationPolicyInputSchema
>;

/**
 * A person a policy reaches who lacks the page operate rule, so they cannot
 * acknowledge from Home triage or answer other pages. They CAN still
 * acknowledge each page they are paged on (`acknowledgeNotifiedPage`).
 */
export const PolicyWarningSchema = z.object({
  kind: z
    .enum(["cannot-operate-pages", "no-alert-channel"])
    .describe(
      "`cannot-operate-pages`: may not respond to alerts of others. `no-alert-channel`: nothing outside Checkstack reaches them.",
    ),
  userId: ResourceIdSchema,
  name: z.string().max(200).nullable(),
  message: z.string().max(500),
});
export type PolicyWarning = z.infer<typeof PolicyWarningSchema>;

export const PolicySaveResultSchema = z.object({
  id: ResourceIdSchema,
  warnings: z.array(PolicyWarningSchema).max(500),
});
export type PolicySaveResult = z.infer<typeof PolicySaveResultSchema>;

export const PreviewPolicyWarningsInputSchema = z.object({
  levels: z.array(EscalationLevelInputSchema).min(1).max(ONCALL_LIMITS.levels),
  policyId: ResourceIdSchema.optional().describe(
    "The policy being edited. Its attachments decide which systems a team Responder grant must cover; omit for a new policy.",
  ),
});

export const PreviewScheduleWarningsInputSchema = z.object({
  userIds: z
    .array(ResourceIdSchema)
    .max(ONCALL_LIMITS.layers * ONCALL_LIMITS.participants)
    .describe("The people of every layer of the rotation."),
});

export const UpdateEscalationPolicyInputSchema = z.object({
  id: ResourceIdSchema,
  name: z.string().trim().min(1).max(100).optional(),
  description: z.string().trim().max(1000).nullable().optional(),
  repeatCount: z.number().int().min(0).max(10).optional(),
  /** Replaces every level, in order. Omit to keep them. */
  levels: z
    .array(EscalationLevelInputSchema)
    .min(1)
    .max(ONCALL_LIMITS.levels)
    .optional(),
  minSeverity: AlertMinSeveritySchema.optional().describe(
    `${ALERT_MIN_SEVERITY_DESCRIPTION} Omit to keep it.`,
  ),
  problemKindIds: AlertProblemKindIdsSchema.nullable()
    .optional()
    .describe(`${ALERT_KINDS_DESCRIPTION} Omit to keep them.`),
});
export type UpdateEscalationPolicyInput = z.input<
  typeof UpdateEscalationPolicyInputSchema
>;

// =============================================================================
// Attachments and the resolved answer
// =============================================================================

export const AttachmentTargetKindSchema = z.enum(["system", "group", "team"]);
export type AttachmentTargetKind = z.infer<typeof AttachmentTargetKindSchema>;

export const AttachmentSchema = z.object({
  id: ResourceIdSchema,
  targetKind: AttachmentTargetKindSchema,
  targetId: ResourceIdSchema,
  scheduleId: ResourceIdSchema,
  policyId: ResourceIdSchema.nullable(),
  /** Whether pages are also raised in the schedule's external provider (the secret name is never shown). */
  hasServiceSecret: z.boolean(),
  /** Alert hand-off: the provider-specific priority alerts are raised with. */
  externalPriority: z.string().max(100).nullable(),
  /** Alert hand-off: the provider-specific escalation target alerts are routed to. */
  externalEscalationTarget: z.string().max(200).nullable(),
  createdAt: z.date(),
});
export type Attachment = z.infer<typeof AttachmentSchema>;

/** Where the answer came from: the target itself or something it inherits from. */
export const OnCallSourceSchema = z.object({
  kind: AttachmentTargetKindSchema,
  id: ResourceIdSchema,
  name: z.string().max(200).nullable(),
});
export type OnCallSource = z.infer<typeof OnCallSourceSchema>;

export const OnCallEscalationLevelSchema = z.object({
  position: z.number().int().min(0),
  timeoutMinutes: z.number().int().min(0),
  callFlowId: z.string().max(100).nullable(),
  /** Everyone this level reaches right now. */
  users: z.array(OnCallUserSchema).max(200),
  /** Set when a schedule of this level could not be read, so `users` may be incomplete. */
  unknownReason: z.string().max(300).nullable().optional(),
});
export type OnCallEscalationLevel = z.infer<typeof OnCallEscalationLevelSchema>;

export const OnCallResultSchema = z.object({
  /** False when nothing is attached to the target (or what it inherits from). */
  attached: z.boolean(),
  source: OnCallSourceSchema.nullable(),
  schedule: z
    .object({ id: ResourceIdSchema, name: z.string().max(100) })
    .nullable(),
  policy: z
    .object({
      id: ResourceIdSchema,
      name: z.string().max(100),
      /** Which problems make the policy alert somebody by itself. */
      ...PolicyAlertFilterSchema.shape,
    })
    .nullable(),
  at: z.date(),
  /** Who is on call at `at`. Empty when the schedule has a gap. */
  current: z.array(ShiftSchema).max(200),
  /** The next change of who is on call, when one is known within 30 days. */
  next: z.array(ShiftSchema).max(200),
  /** The escalation chain resolved at `at`, level by level. */
  escalation: z.array(OnCallEscalationLevelSchema).max(ONCALL_LIMITS.levels),
  repeatCount: z.number().int().min(0).max(10),
  /**
   * Set when who is on call could not be determined (the schedule's provider is
   * not installed, an external provider failed): `current` and the chain are
   * then empty and must not be read as "nobody is on call".
   */
  unknownReason: z.string().max(300).nullable().default(null),
});
export type OnCallResult = z.infer<typeof OnCallResultSchema>;

/** Who is on call on one schedule at a moment, for a list of schedules. */
export const ScheduleOnCallSchema = z.object({
  /** Empty when nobody is on call at that moment (a gap). */
  current: z.array(OnCallUserSchema).max(200),
  /**
   * Set when it could not be determined (the schedule's provider is not
   * installed or did not answer): `current` is then empty and must not be read
   * as "nobody is on call".
   */
  unknownReason: z.string().max(300).nullable(),
});
export type ScheduleOnCall = z.infer<typeof ScheduleOnCallSchema>;
