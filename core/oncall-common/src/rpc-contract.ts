import { z } from "zod";
import {
  createClientDefinition,
  proc,
  ResourceIdSchema,
} from "@checkstack/common";
import { catalogResourceTypes } from "@checkstack/catalog-common";
import { oncallAccess, oncallResourceTypes } from "./access";
import { pluginMetadata } from "./plugin-metadata";
import { oncallPagingSyncProcedures } from "./paging-sync-contract";
import { oncallProviderProcedures } from "./provider-contract";
import {
  AcknowledgeNotifiedPageInputSchema,
  AcknowledgePageInputSchema,
  ListPagesInputSchema,
  PageDetailSchema,
  PageRefInputSchema,
  PageSchema,
  PageSystemInputSchema,
  PageSystemOutputSchema,
} from "./page-schemas";
import {
  AddOverrideInputSchema,
  AttachmentSchema,
  CreateEscalationPolicyInputSchema,
  CreateScheduleInputSchema,
  EscalationPolicySchema,
  EscalationPolicyDetailSchema,
  ListShiftsInputSchema,
  ListShiftsOutputSchema,
  MyShiftSchema,
  MyShiftsInputSchema,
  OnCallResultSchema,
  PolicySaveResultSchema,
  PreviewPolicyWarningsInputSchema,
  PreviewScheduleWarningsInputSchema,
  PolicyWarningSchema,
  OverrideSchema,
  ScheduleDetailSchema,
  ScheduleOnCallSchema,
  ScheduleSummarySchema,
  UpdateEscalationPolicyInputSchema,
  UpdateScheduleInputSchema,
} from "./schemas";

const AtSchema = z
  .date()
  .optional()
  .describe("Point in time to resolve at. Defaults to now.");

/** An omitted field keeps what the target has now; `null` clears it. */
const SetAttachmentFields = {
  scheduleId: ResourceIdSchema.describe(
    "Schedule that answers who is on call.",
  ),
  policyId: ResourceIdSchema.nullable()
    .optional()
    .describe(
      "Escalation policy to use, or null for the schedule alone. Omitted: the current one stays.",
    ),
  externalServiceSecret: z
    .string()
    .min(1)
    .max(200)
    .nullable()
    .optional()
    .describe(
      "Alert hand-off: the NAME of a secret (Settings > Secrets) holding the external provider's service key. Only for a schedule whose provider can raise alerts, and only a secret the caller may use (see listUsableServiceSecrets). When set, on-call alerts for the system are also raised in the external provider and closed with the alert. Never the key itself.",
    ),
  externalPriority: z
    .string()
    .trim()
    .min(1)
    .max(100)
    .nullable()
    .optional()
    .describe(
      "Alert hand-off: the provider-specific priority the alert is raised with (for example P1). Only meaningful together with externalServiceSecret.",
    ),
  externalEscalationTarget: z
    .string()
    .trim()
    .min(1)
    .max(200)
    .nullable()
    .optional()
    .describe(
      "Alert hand-off: the provider-specific escalation policy or team the alert is routed to. Only meaningful together with externalServiceSecret.",
    ),
};

export const oncallContract = {
  ...oncallProviderProcedures,
  ...oncallPagingSyncProcedures,

  // ===========================================================================
  // Schedules
  // ===========================================================================

  listSchedules: proc({
    userType: "authenticated",
    access: [oncallAccess.schedule.read],
    instanceAccess: { by: "listFilter" },
    docs: { summary: "List the on-call schedules the caller can read." },
    ai: {
      label: "List schedules",
      effect: "read",
      callAssistant: true,
      description:
        "List on-call schedules with their time zone and provider. Use it to find a schedule id; use {{tool:oncall.getSchedule}} for its layers.",
    },
  })
    .input(z.object({}).optional())
    .output(z.array(ScheduleSummarySchema).max(1000)),

  getSchedule: proc({
    userType: "authenticated",
    access: [oncallAccess.schedule.read],
    instanceAccess: { by: "id", idParam: "id" },
    docs: {
      summary: "Get one schedule with its layers and upcoming overrides.",
    },
    ai: {
      label: "Get schedule",
      effect: "read",
      callAssistant: true,
      description:
        "Get one on-call schedule with its rotation layers, restrictions and upcoming overrides. Find the id with {{tool:oncall.listSchedules}}.",
    },
  })
    .input(z.object({ id: ResourceIdSchema }))
    .output(ScheduleDetailSchema.nullable()),

  createSchedule: proc({
    userType: "authenticated",
    access: [oncallAccess.schedule.manage],
    instanceAccess: {
      by: "create",
      teamIdParam: "teamId",
      idField: "id",
    },
    docs: {
      summary: "Create an on-call schedule with its layers.",
      sideEffects: ["Grants the owning team ownership of the new schedule."],
    },
    ai: {
      label: "Create on-call schedule",
      effect: "mutate",
      description:
        "Create an on-call schedule: a name, a time zone and rotation layers. A native schedule needs at least one layer to have someone on call. Pass teamId to make a team the owner.",
    },
  })
    .input(CreateScheduleInputSchema)
    .output(z.object({ id: ResourceIdSchema })),

  updateSchedule: proc({
    userType: "authenticated",
    access: [oncallAccess.schedule.manage],
    instanceAccess: { by: "id", idParam: "id" },
    docs: { summary: "Change a schedule and optionally replace its layers." },
    ai: {
      label: "Update schedule",
      effect: "mutate",
      description:
        "Rename a schedule, change its time zone or replace its layers (first layer wins). Find the id with {{tool:oncall.listSchedules}}.",
    },
  })
    .route({ method: "PATCH" })
    .input(UpdateScheduleInputSchema)
    .output(z.object({ id: ResourceIdSchema })),

  deleteSchedule: proc({
    userType: "authenticated",
    access: [oncallAccess.schedule.manage],
    instanceAccess: { by: "id", idParam: "id" },
    deletes: { resourceType: oncallResourceTypes.schedule, idParam: "id" },
    docs: {
      summary: "Delete a schedule with its layers, overrides and attachments.",
      sideEffects: [
        "Removes the schedule from every attachment and from escalation levels that name it.",
      ],
    },
    ai: {
      label: "Delete schedule",
      effect: "destructive",
      description:
        "Permanently delete an on-call schedule, its layers and overrides. Systems, groups and teams attached to it have nobody on call afterwards. Find the id with {{tool:oncall.listSchedules}}.",
    },
  })
    .route({ method: "DELETE" })
    .input(z.object({ id: ResourceIdSchema }))
    .output(z.object({ success: z.boolean() })),

  addOverride: proc({
    userType: "authenticated",
    access: [oncallAccess.schedule.manage],
    instanceAccess: { by: "id", idParam: "scheduleId" },
    docs: {
      summary: "Put one person on call for a period, over the rotation.",
    },
    ai: {
      label: "Create override",
      effect: "mutate",
      description:
        "Add an override: one user is on call from start to end instead of the rotation. Use it for swaps and cover. Find the schedule with {{tool:oncall.listSchedules}}.",
    },
  })
    .input(AddOverrideInputSchema)
    .output(OverrideSchema),

  removeOverride: proc({
    userType: "authenticated",
    access: [oncallAccess.schedule.manage],
    instanceAccess: { by: "id", idParam: "scheduleId" },
    docs: { summary: "Remove an override." },
    ai: {
      label: "Remove override",
      effect: "destructive",
      names: {
        overrideId: { noun: "override", read: { procedure: "getSchedule", partial: true, args: { id: "scheduleId" }, items: "overrides", label: "from {current.start} to {current.end}" } },
      },
      description:
        "Remove an override from a schedule. The rotation applies again for that period. Get the override id from {{tool:oncall.getSchedule}}.",
    },
  })
    .route({ method: "DELETE" })
    .input(
      z.object({ scheduleId: ResourceIdSchema, overrideId: ResourceIdSchema }),
    )
    .output(z.object({ success: z.boolean() })),

  listShifts: proc({
    userType: "authenticated",
    access: [oncallAccess.schedule.read],
    instanceAccess: { by: "id", idParam: "scheduleId" },
    docs: {
      summary: "Who is on call in a period, as final shifts and per layer.",
    },
    ai: {
      label: "List shifts",
      effect: "read",
      callAssistant: true,
      description:
        "List who is on call on one schedule between two times (at most 62 days): the final shifts, and for a native schedule each layer's own shifts. Find the schedule with {{tool:oncall.listSchedules}}.",
    },
  })
    .input(ListShiftsInputSchema)
    .output(ListShiftsOutputSchema),

  myShifts: proc({
    userType: "user",
    access: [oncallAccess.schedule.read],
    // Only ever the caller's OWN shifts, on schedules the caller may read; the
    // type-level gate lets a team-scoped user without the global rule in.
    instanceAccess: { by: "type" },
    docs: { summary: "The caller's own on-call shifts in a period." },
    ai: {
      label: "List my on-call shifts",
      effect: "read",
      callAssistant: true,
      description:
        "List the signed-in user's own on-call shifts between two times (at most 62 days), across every schedule they may read.",
    },
  })
    .input(MyShiftsInputSchema)
    .output(z.array(MyShiftSchema).max(5000)),

  listUsableServiceSecrets: proc({
    userType: "authenticated",
    access: [oncallAccess.schedule.manage],
    // Any schedule manager (global or team) may open the attach editor; the
    // handler narrows the list to the secrets THIS caller may use as a key.
    instanceAccess: { by: "type" },
    accessNote: {
      summary:
        "Names only, never values. A secret is listed only when a save would accept it: the caller may manage every schedule or holds `secrets.secret-reference.operate`, and the secret is inside their secrets read scope. A team manager without either gets an empty list.",
    },
    docs: {
      summary:
        "List the secrets the caller may name as the alert hand-off service key of an attachment.",
    },
    ai: {
      label: "List usable service secrets",
      effect: "read",
      description:
        "List the names of the secrets the caller may use as an alert hand-off service key (never values).",
    },
  }).output(z.array(z.string()).max(1000)),

  // ===========================================================================
  // Who is on call
  // ===========================================================================

  whoIsOnCallForSchedules: proc({
    userType: "authenticated",
    access: [oncallAccess.schedule.read],
    // Schedules the caller cannot read are stripped from the record.
    instanceAccess: { by: "record", key: "schedules" },
    docs: {
      summary:
        "Who is on call on many schedules at once (for the list of schedules).",
      description:
        "Separate from the list itself, so a slow external provider never holds up the list. A schedule that could not be read answers with `unknownReason`.",
    },
    ai: {
      label: "Who is on call on schedules",
      effect: "read",
      callAssistant: true,
      description:
        "Who is on call right now (or at a given time) on several on-call schedules in one call. Find the schedules with {{tool:oncall.listSchedules}}.",
    },
  })
    .route({ method: "POST" })
    .input(
      z.object({
        scheduleIds: z.array(ResourceIdSchema).max(200),
        at: AtSchema,
      }),
    )
    .output(
      z.object({ schedules: z.record(z.string(), ScheduleOnCallSchema) }),
    ),

  whoIsOnCallForSystem: proc({
    userType: "authenticated",
    access: [oncallAccess.schedule.read],
    instanceAccess: {
      by: "parent",
      type: catalogResourceTypes.system,
      action: "read",
      idParam: "systemId",
    },
    docs: {
      summary:
        "Who is on call for a system: its own attachment, else its group's, else its owning team's.",
    },
    ai: {
      label: "Who is on call for system",
      effect: "read",
      callAssistant: true,
      callAssistantFirst: true,
      callAssistantFacts: { systemId: "system" },
      description:
        "Who is on call right now (or at a given time) for one system, with the next handoff and the escalation chain. The system's own attachment wins over its groups', which win over its owning team's. Find the system with {{tool:catalog.listSystems}}.",
    },
  })
    .input(z.object({ systemId: ResourceIdSchema, at: AtSchema }))
    .output(OnCallResultSchema),

  whoIsOnCallForGroup: proc({
    userType: "authenticated",
    access: [oncallAccess.schedule.read],
    instanceAccess: {
      by: "parent",
      type: catalogResourceTypes.group,
      action: "read",
      idParam: "groupId",
    },
    docs: {
      summary:
        "Who is on call for a system group: its attachment, else its owning team's.",
    },
    ai: {
      label: "Who is on call for group",
      effect: "read",
      callAssistant: true,
      description:
        "Who is on call right now (or at a given time) for one system group. Find the group with {{tool:catalog.listGroups}}.",
    },
  })
    .input(z.object({ groupId: ResourceIdSchema, at: AtSchema }))
    .output(OnCallResultSchema),

  whoIsOnCallForGroups: proc({
    userType: "authenticated",
    access: [oncallAccess.schedule.read],
    // The bulk form of whoIsOnCallForGroup for a table of groups: groups the
    // caller cannot read are stripped from the record.
    instanceAccess: {
      by: "parentRecord",
      type: catalogResourceTypes.group,
      action: "read",
      key: "groups",
    },
    docs: {
      summary:
        "Who is on call for many system groups at once (for the groups table).",
    },
    ai: {
      label: "Who is on call for groups",
      effect: "read",
      callAssistant: true,
      description:
        "Who is on call right now (or at a given time) for several system groups in one call. Find the groups with {{tool:catalog.listGroups}}.",
    },
  })
    .route({ method: "POST" })
    .input(
      z.object({
        groupIds: z.array(ResourceIdSchema).max(200),
        at: AtSchema,
      }),
    )
    .output(z.object({ groups: z.record(z.string(), OnCallResultSchema) })),

  whoIsOnCallForTeam: proc({
    userType: "authenticated",
    access: [oncallAccess.schedule.read],
    // The team page is read by team members; the roster is gated by the global
    // read rule that the View on-call capability grants.
    instanceAccess: { by: "global" },
    docs: { summary: "Who is on call for a team." },
    ai: {
      label: "Who is on call for team",
      effect: "read",
      callAssistant: true,
      description:
        "Who is on call right now (or at a given time) for one team. Find the team with {{tool:auth.getTeams}}.",
    },
  })
    .input(z.object({ teamId: ResourceIdSchema, at: AtSchema }))
    .output(OnCallResultSchema),

  // ===========================================================================
  // Attachments
  // ===========================================================================

  listAttachmentsForSchedule: proc({
    userType: "authenticated",
    access: [oncallAccess.schedule.read],
    instanceAccess: { by: "id", idParam: "scheduleId" },
    docs: { summary: "Where a schedule is attached." },
    ai: {
      label: "List attachments for schedule",
      effect: "read",
      callAssistant: true,
      description:
        "List the systems, groups and teams a schedule is attached to. Find the schedule with {{tool:oncall.listSchedules}}.",
    },
  })
    .input(z.object({ scheduleId: ResourceIdSchema }))
    .output(z.array(AttachmentSchema).max(500)),

  setSystemAttachment: proc({
    userType: "authenticated",
    access: [oncallAccess.schedule.manage],
    // Whoever manages the system decides who answers for it.
    instanceAccess: {
      by: "parent",
      type: catalogResourceTypes.system,
      action: "manage",
      idParam: "systemId",
    },
    docs: {
      summary:
        "Attach a schedule (and policy) to a system, or change its attachment.",
    },
    ai: {
      label: "Set system attachment",
      effect: "mutate",
      description:
        "Attach an on-call schedule, and optionally an escalation policy, to one system. It takes the place of the schedule attached before; policy and hand-off fields you omit keep their value, null clears them. Needs manage rights on the system.",
    },
  })
    .input(z.object({ systemId: ResourceIdSchema, ...SetAttachmentFields }))
    .output(AttachmentSchema),

  removeSystemAttachment: proc({
    userType: "authenticated",
    access: [oncallAccess.schedule.manage],
    instanceAccess: {
      by: "parent",
      type: catalogResourceTypes.system,
      action: "manage",
      idParam: "systemId",
    },
    docs: { summary: "Remove a system's own attachment." },
    ai: {
      label: "Remove system attachment",
      effect: "destructive",
      description:
        "Remove the on-call attachment of one system. It then inherits from its groups and owning team.",
    },
  })
    .route({ method: "DELETE" })
    .input(z.object({ systemId: ResourceIdSchema }))
    .output(z.object({ success: z.boolean() })),

  setGroupAttachment: proc({
    userType: "authenticated",
    access: [oncallAccess.schedule.manage],
    instanceAccess: {
      by: "parent",
      type: catalogResourceTypes.group,
      action: "manage",
      idParam: "groupId",
    },
    docs: {
      summary:
        "Attach a schedule (and policy) to a system group, or change its attachment.",
    },
    ai: {
      label: "Set group attachment",
      effect: "mutate",
      description:
        "Attach an on-call schedule, and optionally an escalation policy, to one system group. Systems in the group inherit it unless they have their own. Needs manage rights on the group.",
    },
  })
    .input(z.object({ groupId: ResourceIdSchema, ...SetAttachmentFields }))
    .output(AttachmentSchema),

  removeGroupAttachment: proc({
    userType: "authenticated",
    access: [oncallAccess.schedule.manage],
    instanceAccess: {
      by: "parent",
      type: catalogResourceTypes.group,
      action: "manage",
      idParam: "groupId",
    },
    docs: { summary: "Remove a group's own attachment." },
    ai: {
      label: "Remove group attachment",
      effect: "destructive",
      description: "Remove the on-call attachment of one system group.",
    },
  })
    .route({ method: "DELETE" })
    .input(z.object({ groupId: ResourceIdSchema }))
    .output(z.object({ success: z.boolean() })),

  setTeamAttachment: proc({
    userType: "authenticated",
    access: [oncallAccess.schedule.manage],
    // A team is not a catalog resource; the schedule's own manage grant decides.
    instanceAccess: { by: "id", idParam: "scheduleId" },
    docs: {
      summary:
        "Attach a schedule (and policy) to a team, or change its attachment.",
    },
    ai: {
      label: "Set team attachment",
      effect: "mutate",
      description:
        "Attach an on-call schedule, and optionally an escalation policy, to one team. Systems the team owns inherit it unless they or their groups have their own. Needs manage rights on the schedule.",
    },
  })
    .input(z.object({ teamId: ResourceIdSchema, ...SetAttachmentFields }))
    .output(AttachmentSchema),

  removeTeamAttachment: proc({
    userType: "authenticated",
    access: [oncallAccess.schedule.manage],
    instanceAccess: { by: "id", idParam: "scheduleId" },
    docs: { summary: "Remove a team's attachment of this schedule." },
    ai: {
      label: "Remove team attachment",
      effect: "destructive",
      description: "Remove a schedule from a team it is attached to.",
    },
  })
    .route({ method: "DELETE" })
    .input(z.object({ teamId: ResourceIdSchema, scheduleId: ResourceIdSchema }))
    .output(z.object({ success: z.boolean() })),

  // ===========================================================================
  // Escalation policies
  // ===========================================================================

  listPolicies: proc({
    userType: "authenticated",
    access: [oncallAccess.policy.read],
    instanceAccess: { by: "listFilter" },
    docs: { summary: "List the escalation policies the caller can read." },
    ai: {
      label: "List policies",
      effect: "read",
      callAssistant: true,
      description:
        "List escalation policies with their levels, targets, timeouts and repeat count.",
    },
  })
    .input(z.object({}).optional())
    .output(z.array(EscalationPolicySchema).max(1000)),

  getPolicy: proc({
    userType: "authenticated",
    access: [oncallAccess.policy.read],
    instanceAccess: { by: "id", idParam: "id" },
    docs: {
      summary: "Get one escalation policy with the names of its people.",
    },
    ai: {
      label: "Get policy",
      effect: "read",
      callAssistant: true,
      description:
        "Get one escalation policy. Find the id with {{tool:oncall.listPolicies}}.",
    },
  })
    .input(z.object({ id: ResourceIdSchema }))
    .output(EscalationPolicyDetailSchema.nullable()),

  createPolicy: proc({
    userType: "authenticated",
    access: [oncallAccess.policy.manage],
    instanceAccess: { by: "create", teamIdParam: "teamId", idField: "id" },
    docs: {
      summary: "Create an escalation policy.",
      sideEffects: ["Grants the owning team ownership of the new policy."],
    },
    ai: {
      label: "Create policy",
      effect: "mutate",
      names: {
        "levels.targets.id": { resourceFrom: "kind", types: { user: "auth.users", team: "auth.teams", schedule: "oncall.schedule" } },
        problemKindIds: { noun: "problem kind", read: { plugin: "problems", procedure: "listProblemKinds", match: "kindId" } },
      },
      description:
        "Create an escalation policy: ordered levels, each with targets (a schedule, a user or a team) and a timeout in minutes, plus how often the chain repeats. Optionally limit which problems alert somebody: minSeverity (default every problem) and problemKindIds (default all kinds; ids from {{tool:problems.listProblemKinds}}).",
    },
  })
    .input(CreateEscalationPolicyInputSchema)
    .output(PolicySaveResultSchema),

  updatePolicy: proc({
    userType: "authenticated",
    access: [oncallAccess.policy.manage],
    instanceAccess: { by: "id", idParam: "id" },
    docs: {
      summary: "Change an escalation policy and optionally replace its levels.",
    },
    ai: {
      label: "Update policy",
      effect: "mutate",
      names: {
        "levels.targets.id": { resourceFrom: "kind", types: { user: "auth.users", team: "auth.teams", schedule: "oncall.schedule" } },
        problemKindIds: { noun: "problem kind", read: { plugin: "problems", procedure: "listProblemKinds", match: "kindId" } },
      },
      description:
        "Rename an escalation policy, change its repeat count, replace its levels or change which problems alert somebody (minSeverity, and problemKindIds with ids from {{tool:problems.listProblemKinds}}). Find the id with {{tool:oncall.listPolicies}}. Omitted fields keep their value.",
    },
  })
    .route({ method: "PATCH" })
    .input(UpdateEscalationPolicyInputSchema)
    .output(PolicySaveResultSchema),

  previewPolicyWarnings: proc({
    userType: "authenticated",
    access: [oncallAccess.policy.manage],
    instanceAccess: { by: "type" },
    docs: {
      summary:
        "Who a policy would reach that can only acknowledge the on-call alerts sent to them, or that no channel outside Checkstack reaches.",
    },
    ai: {
      label: "Preview policy warnings",
      effect: "read",
      callAssistant: true,
      description:
        "Check the levels of an escalation policy (before saving) and list the people it reaches who lack the permission to respond to on-call alerts, or who have no channel outside Checkstack an alert could arrive on.",
    },
  })
    .input(PreviewPolicyWarningsInputSchema)
    .output(z.array(PolicyWarningSchema).max(500)),

  previewScheduleWarnings: proc({
    userType: "authenticated",
    access: [oncallAccess.schedule.manage],
    instanceAccess: { by: "type" },
    docs: {
      summary:
        "Which people of a rotation no notification channel outside Checkstack reaches.",
    },
    ai: {
      label: "Preview schedule warnings",
      effect: "read",
      callAssistant: true,
      description:
        "Check the people of an on-call schedule rotation (before saving) and list those who have no channel outside Checkstack an alert could arrive on.",
    },
  })
    .input(PreviewScheduleWarningsInputSchema)
    .output(z.array(PolicyWarningSchema).max(500)),

  deletePolicy: proc({
    userType: "authenticated",
    access: [oncallAccess.policy.manage],
    instanceAccess: { by: "id", idParam: "id" },
    deletes: { resourceType: oncallResourceTypes.policy, idParam: "id" },
    docs: {
      summary: "Delete an escalation policy.",
      sideEffects: [
        "Attachments that used the policy keep their schedule and fall back to one level.",
      ],
    },
    ai: {
      label: "Delete policy",
      effect: "destructive",
      description:
        "Permanently delete an escalation policy. Attachments that used it fall back to their schedule alone. Find the id with {{tool:oncall.listPolicies}}.",
    },
  })
    .route({ method: "DELETE" })
    .input(z.object({ id: ResourceIdSchema }))
    .output(z.object({ success: z.boolean() })),

  // ===========================================================================
  // Pages
  // ===========================================================================

  listPages: proc({
    userType: "authenticated",
    access: [oncallAccess.page.read],
    instanceAccess: { by: "global" },
    accessNote: {
      summary:
        "Rows are limited to systems the caller can read (the global read rule or a team grant on the system); alerts of other systems are never returned, and the count of what is hidden is not disclosed.",
    },
    docs: {
      summary:
        "List on-call alerts: the open and acknowledged ones, or the resolved and expired history.",
    },
    ai: {
      label: "List on-call alerts",
      effect: "read",
      callAssistant: true,
      description:
        "List on-call alerts (each must be acknowledged, escalating to the next person when nobody answers). filter: active (open or acknowledged, default), history (resolved or expired) or all. Optionally narrow to one system. Find systems with {{tool:catalog.listSystems}}.",
    },
  })
    .input(ListPagesInputSchema)
    .output(z.array(PageSchema).max(200)),

  getPage: proc({
    userType: "authenticated",
    access: [oncallAccess.page.read],
    instanceAccess: { by: "global" },
    accessNote: {
      summary:
        "Returns null unless the caller can read the alert's system (the global read rule or a team grant on it).",
    },
    docs: {
      summary:
        "One on-call alert with its timeline: who was notified, how, and who answered.",
    },
    ai: {
      label: "Get on-call alert",
      effect: "read",
      callAssistant: true,
      description:
        "Get one on-call alert with its timeline (levels notified, delivery results per channel, acknowledgement). Find ids with {{tool:oncall.listPages}}.",
    },
  })
    .input(z.object({ pageId: ResourceIdSchema }))
    .output(PageDetailSchema.nullable()),

  pageSystem: proc({
    userType: "authenticated",
    access: [oncallAccess.page.operate],
    // Whoever may act on the system may page the people who answer for it.
    instanceAccess: {
      by: "parent",
      type: catalogResourceTypes.system,
      action: "read",
      idParam: "systemId",
    },
    docs: {
      summary: "Alert the people on call for a system now.",
      sideEffects: [
        "Notifies the people on call at once on every channel they use, including phone calls, and escalates until somebody acknowledges.",
        "Returns the existing on-call alert when one is already open for the same system and problem.",
      ],
    },
    ai: {
      label: "Alert the people on call for a system",
      effect: "mutate",
      names: {
        problemId: { noun: "problem", read: { procedure: "getProblem", plugin: "problems", args: { id: "$id" }, label: "{current.title}" } },
      },
      description:
        "Alert the people on call for a system: they are notified immediately with a critical alert that bypasses quiet hours and digests, and it escalates to the next level when nobody acknowledges. Only when the operator asks. Needs an on-call attachment for the system; pass problemId to link the alert to a problem. Find the system with {{tool:catalog.listSystems}}.",
    },
  })
    .input(PageSystemInputSchema)
    .output(PageSystemOutputSchema),

  acknowledgePage: proc({
    userType: "user",
    access: [oncallAccess.page.operate],
    instanceAccess: {
      by: "parent",
      type: catalogResourceTypes.system,
      action: "read",
      idParam: "systemId",
    },
    docs: {
      summary: "Acknowledge an on-call alert: stop escalating and take it.",
      sideEffects: [
        "Stops the pending escalation, makes the caller the problem's responder and acknowledges the system on Home.",
      ],
    },
    ai: {
      label: "Acknowledge on-call alert",
      effect: "mutate",
      names: {
        pageId: { noun: "alert", read: { procedure: "getPage", args: { pageId: "$id" }, items: "page", label: "{current.title}" } },
      },
      description:
        "Acknowledge an on-call alert so it stops escalating; the caller becomes the responder. Find it with {{tool:oncall.listPages}}.",
    },
  })
    .input(AcknowledgePageInputSchema)
    .output(
      z.object({
        status: z.enum(["acknowledged", "already-acknowledged", "closed"]),
      }),
    ),

  acknowledgeNotifiedPage: proc({
    userType: "user",
    access: [],
    // Authorization is the handler's: the caller was paged on THIS page.
    instanceAccess: { by: "global" },
    accessNote: {
      summary:
        "Handler-enforced: only a person the alert was sent to (a `notified` timeline entry for the caller) may acknowledge it, and only while it is open. Being on call grants this single alert only: no other alert, no resolve, no read of other alerts. Pinned by `notified-ack.test.ts`.",
    },
    docs: {
      summary:
        "Acknowledge an on-call alert that was sent to you, without the operate permission.",
      sideEffects: [
        "Stops the pending escalation, makes the caller the problem's responder and acknowledges the system on Home.",
      ],
    },
    ai: {
      label: "Acknowledge an on-call alert sent to me",
      effect: "mutate",
      names: {
        pageId: { noun: "alert", read: { procedure: "getPage", args: { pageId: "$id" }, items: "page", label: "{current.title}" } },
      },
      description:
        "Acknowledge an on-call alert that was sent to the signed-in user, so it stops escalating. Works without the operate permission, for that alert only.",
    },
  })
    .input(AcknowledgeNotifiedPageInputSchema)
    .output(
      z.object({
        status: z.enum(["acknowledged", "already-acknowledged", "closed"]),
      }),
    ),

  resolvePage: proc({
    userType: "authenticated",
    access: [oncallAccess.page.operate],
    instanceAccess: {
      by: "parent",
      type: catalogResourceTypes.system,
      action: "read",
      idParam: "systemId",
    },
    docs: {
      summary: "Close an on-call alert without waiting for the problem to recover.",
    },
    ai: {
      label: "Resolve on-call alert",
      effect: "mutate",
      names: {
        pageId: { noun: "alert", read: { procedure: "getPage", args: { pageId: "$id" }, items: "page", label: "{current.title}" } },
      },
      description:
        "Resolve an on-call alert (no further escalation). Alerts of a problem resolve by themselves when it closes. Find it with {{tool:oncall.listPages}}.",
    },
  })
    .input(PageRefInputSchema)
    .output(
      z.object({ status: z.enum(["resolved", "already-resolved", "closed"]) }),
    ),
};

export type OncallContract = typeof oncallContract;

/** Client definition: `usePluginClient(OncallApi)` / `clients: { oncall: OncallApi }`. */
export const OncallApi = createClientDefinition({ plugin: pluginMetadata, contract: oncallContract });
