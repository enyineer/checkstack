import { z } from "zod";
import { statusKindSchema } from "@checkstack/common";
import { TriageIssueKindSchema } from "./issue-kinds";

/** A system id in an input: a UUID from the catalog, bounded. */
const SystemIdInput = z
  .string()
  .min(1)
  .max(200)
  .describe("The system's id (a UUID from the catalog system list, never a name).");

/** The optional environment filter shared by the Home reads. */
const EnvironmentIdInput = z
  .string()
  .max(200)
  .nullish()
  .describe(
    "Only systems and issues of this environment (plus environment-less ones). Find ids with the catalog environment list.",
  );

// ─── Vocabulary ──────────────────────────────────────────────────────────────

/**
 * Issue severity, worst first: `critical` > `error` > `warn` > `info`. The
 * value `info` is what people read as "Watch": a system worth a look that is
 * not down or degraded. Everything user-facing says "Watch".
 */
export const TriageSeveritySchema = z.enum(["critical", "error", "warn", "info"]);
export type TriageSeverity = z.infer<typeof TriageSeveritySchema>;


/**
 * The built-in Home scope: every system the caller can see. Triage owns it; every
 * other scope is CONTRIBUTED by a plugin under a qualified id
 * (`<pluginId>.<scope>`, e.g. `navigation.starred`, `catalog.teams`), so a new
 * domain adds its own scope without a core edit.
 */
export const TRIAGE_ALL_SCOPE = "all";

/** A Home scope id: `all` or a contributor's qualified id. */
export const TriageScopeSchema = z
  .string()
  .min(1)
  .max(100)
  .describe(
    "Home scope id: `all` or a contributed scope (see `availableScopes` of getIssues).",
  );
export type TriageScope = z.infer<typeof TriageScopeSchema>;

/** One scope the instance can resolve, as the scope switch lists it. */
export const TriageScopeOptionSchema = z.object({
  id: TriageScopeSchema,
  /** Switch label ("My teams"), from the contributing plugin. */
  label: z.string(),
  /** Lower first; the switch sorts by it, then by id. */
  order: z.number(),
});
export type TriageScopeOption = z.infer<typeof TriageScopeOptionSchema>;

/** Words describing the scope currently shown, supplied by its provider. */
export const TriageScopeInfoSchema = z.object({
  id: TriageScopeSchema,
  label: z.string(),
  /** "Showing systems owned by Payments, Checkout": the sentence under the title. */
  summary: z.string(),
  /** Why the scope shows nothing at all, when it is empty; absent for `all`. */
  emptyText: z.string().optional(),
});
export type TriageScopeInfo = z.infer<typeof TriageScopeInfoSchema>;

/** The legacy signal tone, derived from the severity (kept for `SystemSignal` parity). */
export const TriageToneSchema = z.enum(["error", "warn", "info"]);
export type TriageTone = z.infer<typeof TriageToneSchema>;

// ─── Contributor draft ───────────────────────────────────────────────────────

/**
 * One issue as a SOURCE reports it (before triage dedupes, folds and gates).
 * Sources return drafts for ALL systems; triage applies the per-principal gate.
 * Plain JSON (ISO strings, no Dates) so drafts can live on the shared cache.
 */
export const TriageIssueDraftSchema = z.object({
  systemId: z.string().min(1),
  /**
   * Stable per-source key of the underlying problem (an incident id, a check
   * `configurationId:environmentId`, an objective id, ...). Two drafts with the
   * same `(source, systemId, dedupeKey)` collapse into one issue.
   */
  dedupeKey: z.string().min(1),
  /** Defaults to the source's own kind. */
  kind: TriageIssueKindSchema.optional(),
  severity: TriageSeveritySchema,
  /** Porcelain status the issue stands for; omit for a neutral issue (e.g. a minor incident). */
  status: statusKindSchema.optional(),
  title: z.string().min(1),
  detail: z.string().optional(),
  /** ISO timestamp the problem started, when the source knows it. */
  since: z.string().nullable().optional(),
  environmentId: z.string().nullable().optional(),
  /** How many underlying alerts/runs/lines this issue already stands for. Default 1. */
  foldedCount: z.number().int().min(1).optional(),
  /** Unit of `foldedCount`, e.g. "alerts", "runs", "lines". */
  foldedUnit: z.string().optional(),
  /** Deep link (resolved route path) to where the issue originates. */
  href: z.string().optional(),
  /** Short human reference of the underlying object, e.g. an incident's `INC-208`. */
  reference: z.string().optional(),
  /** The severity in the source's own words ("Critical"), for a kind that spans systems. */
  severityLabel: z.string().optional(),
  /** ISO timestamp of the last change people were told about, for a kind that spans systems. */
  updatedAt: z.string().optional(),
  /**
   * Deep link to the OPEN PROBLEM page for this issue, when one exists (an
   * open metric anomaly, a failing check). The primary click target is
   * `problemHref`, then the incident, then the system.
   */
  problemHref: z.string().nullable().optional(),
  /**
   * Qualified access-rule id the link targets (`href` and `problemHref`) need;
   * the UI renders plain text without it. For a problem link this is the rule
   * the problem KIND's read gate names (there is no global "read problems" rule).
   */
  accessRule: z.string().optional(),
  /** The open incident this issue IS (incident sources set it so checks can fold into it). */
  relatedIncidentId: z.string().optional(),
  /**
   * The upstream system causing this one. A system whose ONLY issues name an
   * upstream folds under it ("Affected downstream") and reads "via" it.
   */
  causedBySystemId: z.string().optional(),
  /**
   * Instance id the per-principal gate checks against the source's resource
   * type. Defaults to `systemId`. Stream sources set the stream id, because
   * their team grants are keyed on streams, not systems.
   */
  gateResourceId: z.string().optional(),
});
export type TriageIssueDraft = z.infer<typeof TriageIssueDraftSchema>;

// ─── Read model ──────────────────────────────────────────────────────────────

/** One issue after merge, dedupe and folding. */
export const TriageIssueSchema = z.object({
  /** Stable fingerprint `${source}:${systemId}:${dedupeKey}`. */
  id: z.string(),
  systemId: z.string(),
  environmentId: z.string().nullable(),
  source: z.string(),
  kind: TriageIssueKindSchema,
  /** Row label of the kind, from the contributing plugin ("Incident"). */
  kindLabel: z.string(),
  /** The kind as a verdict reason, from the contributing plugin ("Open incident"). */
  kindReason: z.string(),
  /** Link label when this issue is its group's primary action ("Open incident"). */
  primaryActionLabel: z.string().optional(),
  severity: TriageSeveritySchema,
  tone: TriageToneSchema,
  /** Porcelain status kind; `null` for a neutral issue (no glyph). */
  status: statusKindSchema.nullable(),
  /**
   * The issue changes the status visitors see on a public status page. Absent
   * for an internal problem, such as a missed SLO.
   */
  countsForVisitors: z.boolean().optional(),
  title: z.string(),
  detail: z.string().optional(),
  since: z.string().nullable(),
  foldedCount: z.number().int().min(1),
  foldedUnit: z.string(),
  href: z.string().optional(),
  /** The open problem page of this issue; see {@link TriageIssueDraftSchema}. */
  problemHref: z.string().nullable(),
  /** Short human reference of the underlying object (`INC-208`), shown before the title. */
  reference: z.string().optional(),
  accessRule: z.string().optional(),
  relatedIncidentId: z.string().optional(),
  causedBySystemId: z.string().optional(),
  /**
   * The {@link TriageSpanningIssueSchema} this issue is one system's part of,
   * for a kind that spans systems.
   */
  spanningId: z.string().optional(),
  /** Issue ids folded INTO this one (e.g. check failures folded into an open incident). */
  foldedIssueIds: z.array(z.string()),
  /** True when an in-progress maintenance demoted this issue to `info`. */
  expectedDuringMaintenance: z.boolean(),
});
export type TriageIssue = z.infer<typeof TriageIssueSchema>;

export const TriageAcknowledgementSchema = z.object({
  byUserId: z.string(),
  byName: z.string(),
  at: z.string(),
  note: z.string().nullable(),
});
export type TriageAcknowledgement = z.infer<typeof TriageAcknowledgementSchema>;

export const TriageOwnerTeamSchema = z.object({
  id: z.string(),
  name: z.string(),
});

/** Where a group's team came from: the "owner" relation, or an "editor" team as fallback. */
export const TriageOwnerSourceSchema = z.enum(["owner", "editor"]);
export type TriageOwnerSource = z.infer<typeof TriageOwnerSourceSchema>;

/** A system folded under the system that causes its problem, with its own status. */
export const TriageDownstreamSystemSchema = z.object({
  systemId: z.string(),
  /** Worst status across its issues; `null` when every issue is neutral. */
  status: statusKindSchema.nullable(),
  /** Oldest known `since` across its issues. */
  since: z.string().nullable(),
  /** Worst status across only the issues that count for visitors; absent when there is none. */
  visitorStatus: statusKindSchema.optional(),
});
export type TriageDownstreamSystem = z.infer<typeof TriageDownstreamSystemSchema>;

/** One affected system, as a spanning issue names it. */
export const TriageSpanningSystemSchema = z.object({
  id: z.string(),
  name: z.string(),
});

/**
 * One issue that affects several systems (an open incident), listed once. The
 * systems keep their own `issues` entry, linked by `spanningId`.
 */
export const TriageSpanningIssueSchema = z.object({
  /** `${source}:${dedupeKey}`. */
  id: z.string(),
  source: z.string(),
  kind: TriageIssueKindSchema,
  kindLabel: z.string(),
  severity: TriageSeveritySchema,
  /** The severity in the source's words ("Critical"). */
  severityLabel: z.string().optional(),
  status: statusKindSchema.nullable(),
  title: z.string(),
  reference: z.string().optional(),
  since: z.string().nullable(),
  updatedAt: z.string().nullable(),
  href: z.string().optional(),
  accessRule: z.string().optional(),
  /** Label of its link ("View incident"). */
  actionLabel: z.string().optional(),
  /** Up to {@link SPANNING_SYSTEMS_SHOWN} affected systems the caller can read, by name. */
  systems: z.array(TriageSpanningSystemSchema),
  /** All affected systems the caller can read. */
  systemCount: z.number().int().min(1),
  /** At least one affected system is in the scope shown. */
  inScope: z.boolean(),
  /** Set when every affected system is acknowledged: the latest of them. */
  acknowledgement: TriageAcknowledgementSchema.nullable(),
});
export type TriageSpanningIssue = z.infer<typeof TriageSpanningIssueSchema>;

/** Affected systems a spanning issue names; the rest is a number. */
export const SPANNING_SYSTEMS_SHOWN = 3;

/** One system with at least one issue. */
export const TriageGroupSchema = z.object({
  systemId: z.string(),
  systemName: z.string(),
  /** Resolved route to the system page, when the catalog provides one. */
  systemHref: z.string().nullable(),
  ownerTeam: TriageOwnerTeamSchema.nullable(),
  /**
   * `owner` when `ownerTeam` owns the system, `editor` when no team owns it and
   * this is a team that can edit it; `null` when there is no team at all.
   */
  ownerSource: TriageOwnerSourceSchema.nullable(),
  /**
   * The person handling the system's open problems ("Responder: Ada"), shown
   * next to the owner team. Absent or null when nobody is named.
   */
  responder: z
    .object({
      userId: z.string(),
      name: z.string(),
      /** Other people handling the system's other open problems. */
      others: z.number().int().min(0).optional(),
    })
    .nullable()
    .optional(),
  /** Worst Porcelain status across the group (`worstStatus`, PLAN.md M15); `null` when every issue is neutral. */
  status: statusKindSchema.nullable(),
  worstSeverity: TriageSeveritySchema,
  /** Oldest known `since` across the issues. */
  since: z.string().nullable(),
  issues: z.array(TriageIssueSchema),
  /** Sum of `foldedCount` across the issues. */
  foldedTotal: z.number().int(),
  /**
   * Systems folded under this one because their ONLY problem is that they
   * depend on it, each with its own status. They have no group of their own,
   * but a list that shows them on their own row needs one: read it through `verdictsFromGroups`, never from the groups alone.
   */
  downstream: z.array(TriageDownstreamSystemSchema),
  acknowledgement: TriageAcknowledgementSchema.nullable(),
  /** The CALLER's own snooze, if any (snooze is personal). */
  snoozedUntil: z.string().nullable(),
  /** Hash of the sorted `source:severity` pairs; acks and snoozes clear when it escalates. */
  fingerprint: z.string(),
});
export type TriageGroup = z.infer<typeof TriageGroupSchema>;

/**
 * Read triage's issue groups AS a wall link's creator: every source is gated by
 * the creator's own rules and team grants (the same per-principal gate as the
 * signed-in `getIssues`), so a view never shows more than the creator may read.
 * A provider that needs a system's issue verdict uses this instead of a
 * trusted (service) read, which sees every source.
 */
export type TriageCreatorIssueReader = (args: {
  systemIds: readonly string[];
  environmentId?: string | null;
}) => Promise<TriageGroup[]>;

/**
 * Per listed system, its issue verdict (the group's worst status; `null` =
 * only neutral issues), keyed by system id. It is also the key the access
 * middleware authorizes on (`parentRecord` on `catalog.system`): a system the
 * caller may not read is stripped, and a caller holding neither the issues
 * rule nor a team grant on any system is refused.
 */
export const SystemStatusesSchema = z.record(
  z.string(),
  statusKindSchema.nullable(),
);

export const GetIssuesInputSchema = z.object({
  /** Default: `teams` when the caller has teams with systems, else `all`. Ignored when systems are given. */
  scope: TriageScopeSchema.optional(),
  /** Narrow to one system (system page banner). A system UUID, never a name. */
  systemId: z
    .string()
    .max(200)
    .optional()
    .describe(
      "A system UUID exactly as returned by the catalog system list, never a system name.",
    ),
  /** Narrow to several systems (AI). System UUIDs, never names. */
  systemIds: z
    .array(
      z
        .string()
        .max(200)
        .describe(
          "A system UUID exactly as returned by the catalog system list, never a system name.",
        ),
    )
    .max(500)
    .optional()
    .describe(
      "Optional system UUIDs (from the catalog system list) to narrow the answer. If the operator names a system, resolve the name to its id first; omit to cover all systems you can see.",
    ),
  /** Only issues of this environment (plus environment-less ones). */
  environmentId: EnvironmentIdInput,
  includeSnoozed: z
    .boolean()
    .optional()
    .describe("Also list systems the caller snoozed."),
  includeAcknowledged: z
    .boolean()
    .optional()
    .describe("Also list systems someone acknowledged."),
});
export type GetIssuesInput = z.infer<typeof GetIssuesInputSchema>;

export const GetIssuesOutputSchema = z.object({
  groups: z.array(TriageGroupSchema),
  /**
   * Issues that affect several systems (open incidents), each once. All of the
   * scope, plus the worst urgent ones OUTSIDE it (`inScope: false`), so an
   * outage elsewhere is never invisible. Empty when the caller narrowed the
   * read to specific systems.
   */
  spanningIssues: z.array(TriageSpanningIssueSchema),
  /**
   * Systems in scope the caller can read with NO issue in ANY source. A system
   * whose problem sits in a source the caller cannot read (see
   * `inaccessibleSources`) is not counted as healthy. `null` when that cannot be
   * told honestly: the size of the scope is unknown, or a source failed so its
   * problems may be missing.
   */
  healthy: z.object({
    count: z.number().int().nullable(),
    /**
     * Systems in scope with no issue whose status nothing measures (no health
     * check assigned). They are NOT in `count`: no data is never "Up". `null`
     * when it cannot be told (a coverage source failed).
     */
    noData: z.number().int().nullable(),
  }),
  totals: z.object({
    issues: z.number().int(),
    systems: z.number().int(),
    folded: z.number().int(),
  }),
  /** Groups hidden by the caller's own snooze (shown again with `includeSnoozed`). */
  snoozed: z.number().int(),
  scope: TriageScopeSchema,
  /** Scopes this instance can resolve for the caller (`all` always; others when a provider is installed). */
  availableScopes: z.array(TriageScopeOptionSchema),
  /** Label, summary sentence and empty text of the scope shown. */
  scopeInfo: TriageScopeInfoSchema,
  /** Sources that were read (the answer covers these). */
  checkedSources: z.array(z.string()),
  /** Sources the caller may not read: NOT checked, so not "clear". */
  inaccessibleSources: z.array(z.string()),
  /** Sources that errored: also not reflected in `groups`. */
  failedSources: z.array(z.string()),
  /**
   * Of `failedSources`, those with a kind of issue that counts for visitors. When
   * one is named here, no `visitorStatus` proves that a system works.
   */
  failedSourcesForVisitors: z.array(z.string()).optional(),
  /**
   * Human label (the source's title, e.g. "Dependency problems") for every id in
   * `checkedSources`, `inaccessibleSources` and `failedSources`, so a client can
   * say "Not checked: Dependency problems" instead of showing raw ids.
   */
  sourceLabels: z.record(z.string(), z.string()).optional(),
  generatedAt: z.string(),
  /** Each listed group's verdict, keyed by system id (see `SystemStatusesSchema`). */
  systemStatuses: SystemStatusesSchema,
  /**
   * Early signals: systems in scope with an UNCONFIRMED anomaly ("suspicious").
   * They are not issues (they never notify), so they are only counted here.
   * `href` opens the anomalies page on them. `null` when there are none, or the
   * caller cannot read the source.
   */
  earlySignals: z
    .object({ systemCount: z.number().int().min(1), href: z.string() })
    .nullable(),
  /**
   * Systems that are Down or Degraded OUTSIDE the requested scope and that the
   * caller can read (an unreadable system is never counted). A system whose
   * problems are all listed in `spanningIssues` is not counted again. `null` when the
   * scope already is "all", or the caller narrowed to specific systems.
   */
  outsideScope: z
    .object({ down: z.number().int().min(0), degraded: z.number().int().min(0) })
    .nullable(),
});
export type GetIssuesOutput = z.infer<typeof GetIssuesOutputSchema>;

export const GetIssueCountInputSchema = z.object({
  scope: TriageScopeSchema.optional(),
  /**
   * The top bar's environment, as Home passes it to `getIssues`, so the
   * badge counts the same systems Home lists.
   */
  environmentId: EnvironmentIdInput,
});
export const GetIssueCountOutputSchema = z.object({
  /** Visible (not snoozed) groups nobody acknowledged: the nav badge. */
  unacknowledged: z.number().int(),
  /** Visible (not snoozed) groups. */
  total: z.number().int(),
  /** Worst status of the visible groups (favicon), `null` when all clear. */
  worstStatus: statusKindSchema.nullable(),
  scope: TriageScopeSchema,
  /** The verdict of each visible (not snoozed) group, keyed by system id. */
  systemStatuses: SystemStatusesSchema,
});
export type GetIssueCountOutput = z.infer<typeof GetIssueCountOutputSchema>;

/** Where a system was acknowledged: on Home, or by answering one on-call alert. */
export const AcknowledgeSourceSchema = z.enum(["home", "alert"]);
export type AcknowledgeSource = z.infer<typeof AcknowledgeSourceSchema>;

export const AcknowledgeSystemInputSchema = z.object({
  systemId: SystemIdInput,
  note: z
    .string()
    .max(280)
    .optional()
    .describe("Optional short note shown next to who is handling it."),
  source: AcknowledgeSourceSchema.default("home").describe(
    "Leave it out. `alert` says that one on-call alert was answered, so the system's other alerts keep escalating.",
  ),
});
export const AcknowledgeSystemOutputSchema = z.object({
  acknowledgement: TriageAcknowledgementSchema,
});

export const SystemIdInputSchema = z.object({ systemId: SystemIdInput });
export const OkOutputSchema = z.object({ ok: z.literal(true) });

/** Longest snooze allowed. */
export const MAX_SNOOZE_MS = 7 * 24 * 3_600_000;

export const SnoozeSystemInputSchema = z.object({
  systemId: SystemIdInput,
  /** RFC 3339 with offset, in the future and at most 7 days ahead. */
  until: z.iso
    .datetime({ offset: true })
    .describe(
      "When the snooze ends: RFC 3339 with an offset, in the future and at most 7 days ahead.",
    ),
});
export const SnoozeSystemOutputSchema = z.object({ snoozedUntil: z.string() });

// ─── My tasks ────────────────────────────────────────────────────────────────

export const TriageTaskSchema = z.object({
  /** Stable id `${sourceId}:${localId}`. */
  id: z.string(),
  sourceId: z.string(),
  /** The task kind id, `<pluginId>.<kind>`, declared by the contributing source. */
  kind: z.string(),
  /** What the kind is called on the card ("Incident needs an update"), from its declaration. */
  kindLabel: z.string(),
  /** Visible call to action when the task links somewhere ("Post an update"). */
  actionLabel: z.string().optional(),
  /** Strip order: lower first (ties keep the source's own order). */
  rank: z.number(),
  /** Noun of a due countdown ("Maintenance" -> "Maintenance in 2h"); absent = no countdown. */
  dueNoun: z.string().optional(),
  title: z.string(),
  detail: z.string().optional(),
  dueAt: z.string().optional(),
  href: z.string().optional(),
  systemId: z.string().optional(),
});
export type TriageTask = z.infer<typeof TriageTaskSchema>;

export const GetMyTasksInputSchema = z
  .object({
    /** Home scope to read the tasks in; default as for `getIssues`. */
    scope: TriageScopeSchema.optional(),
    /** Only systems that exist in this environment (plus environment-less ones). */
    environmentId: EnvironmentIdInput,
  })
  .optional();

export const GetMyTasksOutputSchema = z.object({
  tasks: z.array(TriageTaskSchema),
  /**
   * Number of tasks per system id (tasks without a system are not counted).
   * Keyed by system so the contract can strip systems the caller cannot read.
   */
  systemTaskCounts: z.record(z.string(), z.number().int().min(0)),
  checkedSources: z.array(z.string()),
  inaccessibleSources: z.array(z.string()),
  failedSources: z.array(z.string()),
  /** Human label for every source id above (see `GetIssuesOutput.sourceLabels`). */
  sourceLabels: z.record(z.string(), z.string()).optional(),
});
export type GetMyTasksOutput = z.infer<typeof GetMyTasksOutputSchema>;

/** Notification "Acknowledge" button action contributed by triage-backend. */
export const TRIAGE_ACKNOWLEDGE_ACTION_ID = "triage.acknowledge";

/** Params a notification attaches to its Acknowledge button. */
export const TriageAcknowledgeActionParamsSchema = z.object({
  systemIds: z.array(SystemIdInput).min(1).max(50),
});
export type TriageAcknowledgeActionParams = z.infer<
  typeof TriageAcknowledgeActionParamsSchema
>;
