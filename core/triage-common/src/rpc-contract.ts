import { createClientDefinition, proc } from "@checkstack/common";
import { z } from "zod";
import { pluginMetadata } from "./plugin-metadata";
import { TRIAGE_SYSTEM_RESOURCE_TYPE, triageAccess } from "./access";
import { projectIssuesForModel } from "./ai-projection";
import {
  AcknowledgeSystemInputSchema,
  AcknowledgeSystemOutputSchema,
  GetIssueCountInputSchema,
  GetIssueCountOutputSchema,
  GetIssuesInputSchema,
  GetIssuesOutputSchema,
  GetMyTasksInputSchema,
  GetMyTasksOutputSchema,
  OkOutputSchema,
  SnoozeSystemInputSchema,
  SnoozeSystemOutputSchema,
  SystemIdInputSchema,
} from "./schemas";
import {
  GetCoverageGapSystemsInputSchema,
  GetCoverageGapSystemsOutputSchema,
  GetCoverageGapsOutputSchema,
  GetScopeSystemIdsOutputSchema,
  HomeScopeInputSchema,
} from "./home-coverage";
import {
  GetHomePreferencesOutputSchema,
  RecordHomeVisitOutputSchema,
  SetHomePreferencesInputSchema,
} from "./home-preferences";
import {
  CreateWallLinkInputSchema,
  CreateWallLinkOutputSchema,
  GetWallInputSchema,
  GetWallLinkSnapshotInputSchema,
  GetWallLinkSnapshotOutputSchema,
  RevokeWallLinkInputSchema,
  RevokeWallLinkOutputSchema,
  SearchWallLinkSystemsInputSchema,
  SignedInWallSnapshotSchema,
  SearchWallLinkSystemsOutputSchema,
  WallLinkSchema,
} from "./wall";

/**
 * The per-source gate shared by every issue read. Handler-enforced (it is a
 * graded, per-source decision over a DB-derived set), pinned by the behavioral
 * tests in `triage-backend/src/gate.test.ts`.
 */
const ISSUES_TEAM_NOTE =
  "The issues rule is held globally, or (users and applications) satisfied by " +
  "a team grant on a system: such a caller sees issues only for the systems " +
  "its team grants let it read, and a caller with neither is refused. ";

const ISSUES_ACCESS_NOTE =
  "Each issue source is gated separately: a caller holding the source's global " +
  "read rule sees everything it reports that is not private to a team the caller " +
  "is not in, a service caller sees everything; a user or application without it sees only the systems (or streams) its team grants " +
  "allow on the source's resource type (a source whose issues are all elsewhere " +
  "still counts as checked when such a caller holds a grant on any object of " +
  "its type); anyone else sees nothing from that " +
  "source, which is then listed in inaccessibleSources instead of read as clear. " +
  "Every issue is also intersected with the systems the caller may read, and an " +
  "issue caused by another system is left out unless the caller may read that " +
  "system too. An " +
  "anonymous visitor (the Anonymous role must hold the issues rule) gets the " +
  "same per-source gate with no team grants: only sources whose own rule the " +
  "Anonymous role holds, only systems that are not team-private, no issue " +
  "detail text, no word on who is handling it, no snooze, no owner team, and only the All " +
  "scope.";

/**
 * Handler-enforced gate of the Home scope reads, pinned by the behavioral
 * tests in `triage-backend/src/home-scope.test.ts`.
 */
const HOME_SCOPE_NOTE =
  "Resolves the caller's Home scope and narrows it to the systems the caller " +
  "may see problems for, exactly like getIssues: with the issues rule held " +
  "globally, every system the caller may read; without it, only the systems " +
  "a team grant lets the caller read. A caller with neither, and an " +
  "anonymous visitor, gets nothing.";

/** Handler-enforced create gate, pinned by `wall-links.test.ts`. */
const WALL_LINK_CREATE_NOTE =
  "Needs the wall-link manage rule, and the frozen scope may not exceed the " +
  "creator's own view: every system must be readable by the creator (a " +
  "global catalog read rule or a team grant), and every team must be one of " +
  "the creator's teams. A dashboard link additionally needs a dashboard the " +
  "creator can view. Only interactive user sessions may create a link.";

/** Handler-enforced picker gate: the same view the create gate uses. */
const WALL_LINK_PICKER_NOTE =
  "Lists only systems the caller can read (a global catalog read rule or a " +
  "team grant), the same set a wall link may freeze.";

/** Handler-enforced anonymous read, pinned by `wall-links.test.ts`. */
const WALL_LINK_READ_NOTE =
  "Anyone holding an active link's token (the anonymous role holds the rule " +
  "by default). Unknown, revoked and expired tokens answer `unavailable` " +
  "alike; each link, and each client address for `unavailable` answers, is " +
  "limited to a fixed number of reads per minute across all servers. The " +
  "answer is the link's FROZEN scope, narrowed at every read to what its " +
  "creator can still read (a link whose creator lost all access, or no " +
  "longer exists, is revoked), read with trusted access and reduced to a " +
  "public-safe allow-list: system names, statuses, incident numbers, times " +
  "and heartbeat strips only. A dashboard link is read the same way, as its " +
  "creator: the dashboard must still be viewable by the creator (otherwise " +
  "the link is revoked), and every panel query is narrowed to the systems " +
  "and streams the creator can still read; a panel with nothing left, or " +
  "whose data source has no server-side snapshot reader, is returned as a " +
  "placeholder instead of data.";

/** The AI tool name kept from the former hand-authored ai-backend tool. */
export const SYSTEM_ISSUES_TOOL_NAME = "system.issues";

/**
 * Triage RPC contract. `getIssues` is the one cross-system "what needs
 * attention" read behind Home, the system-page banner, nav badges, the favicon
 * and the `system.issues` AI tool.
 */
export const triageContract = {
  getIssues: proc({
    // `public`: an anonymous visitor holding the (publicSafe) issues rule gets
    // the guest view. Per-user state (tasks, snooze, Home preferences) stays on
    // signed-in-only procedures.
    userType: "public",
    access: [triageAccess.issues],
    // The issues rule globally, or a team grant on a system: the middleware
    // strips `systemStatuses` keys of systems the caller cannot read and
    // refuses a caller with neither; the handler narrows the groups the same
    // way (`issueScopeSystemIds`, pinned by `issue-scope.test.ts`).
    instanceAccess: {
      by: "parentRecord",
      type: TRIAGE_SYSTEM_RESOURCE_TYPE,
      action: "read",
      key: "systemStatuses",
    },
    accessNote: { summary: ISSUES_TEAM_NOTE + ISSUES_ACCESS_NOTE },
    ai: {
      label: "Gather system problems",
      effect: "read",
      callAssistant: true,
      id: SYSTEM_ISSUES_TOOL_NAME,
      core: true,
      description:
        "Return all current system problems - failing health checks (one per check), missed (breaching) or at-risk SLOs, active anomalies, open incidents, active maintenances, dependency problems, log/metric/trace spikes and failed automation runs - grouped by system, worst first, in one call. Use this first whenever asked whether there are any problems, what is wrong, what is down, or for an overall health overview, before reaching for any per-domain tool. Optionally pass systemIds to narrow the answer; each must be a system UUID from {{tool:catalog.listSystems}}, not a name (a name matches nothing and looks like 'no problems'), so resolve a named system to its id first. Each system shows who acknowledged it, if anyone. The result lists `checkedSources`, plus `inaccessibleSources` (you lack permission to read these, so they were not checked and must not be reported as clear) and `failedSources` (errored). If either is non-empty, tell the operator those sources could not be checked.",
      projectResult: projectIssuesForModel,
    },
  })
    .input(GetIssuesInputSchema)
    .output(GetIssuesOutputSchema),

  getIssueCount: proc({
    docs: {
      summary: "Count current problems for the navigation badge (public)",
      description: "Badge counter for the navigation shell. Agents read the problems with `system.issues`, which returns the same totals.",
    },
    operationType: "query",
    userType: "public",
    access: [triageAccess.issues],
    instanceAccess: {
      by: "parentRecord",
      type: TRIAGE_SYSTEM_RESOURCE_TYPE,
      action: "read",
      key: "systemStatuses",
    },
    accessNote: { summary: ISSUES_TEAM_NOTE + ISSUES_ACCESS_NOTE },
    ai: {
      exclude:
        "Badge counter for the navigation shell. Agents read the problems themselves with system.issues, which returns the same totals.",
    },
  })
    .input(GetIssueCountInputSchema)
    .output(GetIssueCountOutputSchema),

  acknowledgeSystem: proc({
    userType: "user",
    // Acknowledging is acting on an existing problem, not configuring: an
    // OPERATE rule (`triage.issues.operate`, "Acknowledge problems"). The
    // per-system decision is READ on the system (`parent`): a Responder
    // acknowledges what they can see. The middleware enforces the own operate
    // rule globally or via the Responder role (or higher) of a team on the
    // system.
    // Snooze is personal and stays on the read rule.
    access: [triageAccess.acknowledge],
    instanceAccess: { by: "parent", type: TRIAGE_SYSTEM_RESOURCE_TYPE, action: "read", idParam: "systemId" },
    ai: {
      label: "Acknowledge system",
      effect: "mutate",
      description:
        "Acknowledge a system's current problems on Home so others see someone is on it. It is shared, does not silence notifications, and clears by itself when the system recovers or gets worse. Only acknowledge when the operator asks. Get the system id from {{tool:system.issues}} or {{tool:catalog.listSystems}}.",
    },
  })
    .input(AcknowledgeSystemInputSchema)
    .output(AcknowledgeSystemOutputSchema),

  unacknowledgeSystem: proc({
    userType: "user",
    access: [triageAccess.acknowledge],
    instanceAccess: { by: "parent", type: TRIAGE_SYSTEM_RESOURCE_TYPE, action: "read", idParam: "systemId" },
    ai: {
      label: "Stop handling a system",
      effect: "mutate",
      description:
        "Stop marking a system on Home as being handled, so it shows as unhandled again. Get the system id from {{tool:system.issues}}.",
    },
  })
    .input(SystemIdInputSchema)
    .output(OkOutputSchema),

  snoozeSystem: proc({
    userType: "user",
    // Personal, so on the issues READ rule, decided per system like
    // acknowledge: the rule held globally or through a team grant on the
    // system, plus read access to the system (`parent`).
    access: [triageAccess.issues],
    instanceAccess: { by: "parent", type: TRIAGE_SYSTEM_RESOURCE_TYPE, action: "read", idParam: "systemId" },
    ai: {
      label: "Hide a system for a while",
      effect: "mutate",
      description:
        "Hide a system from your own Home until a time (at most 7 days ahead, RFC 3339 with offset); it comes back early if it gets worse. Snooze is personal: nobody else's Home changes. Get the system id from {{tool:system.issues}}.",
    },
  })
    .input(SnoozeSystemInputSchema)
    .output(SnoozeSystemOutputSchema),

  unsnoozeSystem: proc({
    userType: "user",
    access: [triageAccess.issues],
    instanceAccess: { by: "parent", type: TRIAGE_SYSTEM_RESOURCE_TYPE, action: "read", idParam: "systemId" },
    ai: {
      label: "Show a hidden system again",
      effect: "mutate",
      description:
        "End your own snooze of a system so it shows on your Home again. Get the system id from {{tool:system.issues}}.",
    },
  })
    .input(SystemIdInputSchema)
    .output(OkOutputSchema),

  getHomePreferences: proc({
    userType: "user",
    access: [],
    ai: {
      label: "Get home preferences",
      effect: "read",
      callAssistant: true,
      description:
        "Get the current user's Home preferences: which triage scope they chose for Home (starred, teams for My teams, or all; null means nothing was chosen yet), which lower-band Home sections they hid, and when they last opened Home. Each user only ever reads their own.",
    },
  }).output(GetHomePreferencesOutputSchema),

  setHomePreferences: proc({
    userType: "user",
    access: [],
    ai: {
      label: "Set home preferences",
      effect: "mutate",
      description:
        "Change the current user's Home preferences: the triage scope (starred, teams for My teams, or all) and/or the hidden lower-band sections. It decides what the Home page, the Home badge and the browser tab icon show for this user on every device. Give only what changes. Read the current values with {{tool:triage.getHomePreferences}}.",
    },
  })
    .input(SetHomePreferencesInputSchema)
    .output(GetHomePreferencesOutputSchema),

  recordHomeVisit: proc({
    operationType: "mutation",
    userType: "user",
    access: [],
    docs: {
      summary: "Record that the user opened Home",
      description:
        "Stamps the caller's last Home visit and returns the visit before it, which sections such as Changed since your last visit compare against. A visit within a minute of the stored one counts as the same visit.",
    },
    ai: {
      exclude:
        "Plumbing: the Home page stamps the visit when it opens. Not something an agent does on the user's behalf.",
    },
  }).output(RecordHomeVisitOutputSchema),

  getMyTasks: proc({
    userType: "user",
    access: [triageAccess.issues],
    // The issues rule globally, or a team grant on a system (the same gate as
    // `getIssues`): the middleware strips `systemTaskCounts` keys of systems the
    // caller cannot read and refuses a caller with neither; the handler narrows
    // the tasks the same way (`issueScopeSystemIds`, pinned by
    // `service.test.ts` and `router-access.test.ts`).
    instanceAccess: {
      by: "parentRecord",
      type: TRIAGE_SYSTEM_RESOURCE_TYPE,
      action: "read",
      key: "systemTaskCounts",
    },
    accessNote: {
      summary:
        ISSUES_TEAM_NOTE +
        "Each task source is gated separately on its own global rule and the caller's team grants; the global rule does not show what is private to a team the caller is not in. A source the caller cannot read is listed in inaccessibleSources. A task naming a system is kept only when the caller may see issues for that system.",
    },
    ai: {
      label: "Get my tasks",
      effect: "read",
      callAssistant: true,
      description:
        "List the current user's Home task strip: follow-ups (systems they acknowledged or snoozed), maintenance starting within a day that they manage, upcoming maintenance in the next 7 days on systems they can read, the systems they are the on-call contact for, open incidents waiting for an update, and recently failed automation runs. Pass scope (starred, teams for My teams, or all) and environmentId to read it in the same scope and environment as their Home; default as for {{tool:system.issues}}. Each task has a kind, title, link and optional due time.",
    },
  })
    .input(GetMyTasksInputSchema)
    .output(GetMyTasksOutputSchema),

  getScopeSystemIds: proc({
    operationType: "query",
    userType: "authenticated",
    access: [],
    accessNote: { summary: HOME_SCOPE_NOTE },
    docs: {
      summary: "List the systems of a Home scope",
      description:
        "The ids of the systems in the chosen Home scope (starred, My teams or All) and top-bar environment that the caller may see problems for: the exact set `getIssues` reads, so another Home section (SLOs, recurring problems, coverage) can ask about the same systems.",
    },
    ai: {
      exclude:
        "Plumbing for the Home page sections. Agents list systems with catalog.listSystems and read problems with system.issues.",
    },
  })
    .input(HomeScopeInputSchema.optional())
    .output(GetScopeSystemIdsOutputSchema),

  getCoverageGaps: proc({
    userType: "authenticated",
    access: [],
    accessNote: { summary: HOME_SCOPE_NOTE + " Each count covers only those systems." },
    docs: {
      summary: "Count the coverage gaps of a Home scope",
      description:
        "How many systems of the Home scope lack something a system should have: an owner team, a health check, an alert route. Plugins contribute each count; a count of zero is omitted. When one contributor fails, the others are still returned and `partial` is true.",
    },
    ai: {
      label: "Get coverage gaps",
      effect: "read",
      callAssistant: true,
      description:
        "Count the coverage gaps of the systems in a Home scope (starred, teams for My teams, or all): systems without an owner team, without health checks and without an alert route. Zero counts are omitted. If partial is true, one gap type could not be counted, so do not call the list complete. Each gap has a link to list or fix the systems.",
    },
  })
    .input(HomeScopeInputSchema.optional())
    .output(GetCoverageGapsOutputSchema),

  getCoverageGapSystems: proc({
    operationType: "query",
    userType: "authenticated",
    access: [],
    accessNote: {
      summary:
        HOME_SCOPE_NOTE +
        " The list is exactly the systems the gap's count counted, so a caller never learns of a system it may not see. An unknown gap id is NOT_FOUND.",
    },
    docs: {
      summary: "List the systems that have a coverage gap",
      description:
        "The ids of the systems of a Home scope that have one coverage gap (`no-owner`, `no-checks`, `no-alert-route`), computed by the same contributor as the count in getCoverageGaps, so the list and the count agree. The Systems page filters by this set.",
    },
    ai: {
      exclude:
        "Plumbing for the Systems page filter. Agents read the counts with triage.getCoverageGaps and list systems with catalog.listSystems.",
    },
  })
    .input(GetCoverageGapSystemsInputSchema)
    .output(GetCoverageGapSystemsOutputSchema),

  // ─── Wall screen (04 K2) ──────────────────────────────────────────────────

  getWall: proc({
    docs: {
      summary: "Build the wall screen snapshot for the signed-in viewer",
      description: "Render model of the wall screen: tiles for the systems in scope the caller can read, with status strips. Agents read the same data with `system.issues`.",
    },
    operationType: "query",
    userType: "authenticated",
    access: [triageAccess.issues],
    // Same gate as `getIssues`: the middleware strips `systemStatuses` keys of
    // systems the caller cannot read and refuses a caller with neither the
    // issues rule nor a team grant on a system; the handler narrows the tiles
    // the same way (`issueScopeSystemIds`).
    instanceAccess: {
      by: "parentRecord",
      type: TRIAGE_SYSTEM_RESOURCE_TYPE,
      action: "read",
      key: "systemStatuses",
    },
    accessNote: {
      summary:
        ISSUES_TEAM_NOTE +
        ISSUES_ACCESS_NOTE +
        " Tiles list the systems in scope the caller can read; each heartbeat source is gated the same way.",
    },
    ai: {
      exclude:
        "Render model of the wall screen. Agents read the same problems with system.issues and the status strips with healthcheck.getBulkSystemHeartbeat.",
    },
  })
    .input(GetWallInputSchema)
    .output(SignedInWallSnapshotSchema),

  // ─── Wall links (04 K3) ───────────────────────────────────────────────────

  createWallLink: proc({
    docs: {
      summary: "Create an anonymous wall link (kiosk URL) for Home or a dashboard",
      sideEffects: [
        "Stores the link and returns its token once (it cannot be retrieved again); anyone holding the URL sees the frozen scope without signing in.",
      ],
      notes: [
        "Needs the wall links manage rule; the scope is frozen at creation.",
      ],
      idempotent: false,
    },
    operationType: "mutation",
    userType: "user",
    access: [triageAccess.wallLinks],
    instanceAccess: { by: "global" },
    accessNote: { summary: WALL_LINK_CREATE_NOTE },
    ai: {
      exclude:
        "Mints an anonymous credential that shows systems or a dashboard to anyone holding the URL. An agent must never create credentials; managers create wall links (Home or dashboard) under Settings > Organization > Wall links.",
    },
  })
    .input(CreateWallLinkInputSchema)
    .output(CreateWallLinkOutputSchema),

  searchWallLinkSystems: proc({
    userType: "user",
    access: [triageAccess.wallLinks],
    instanceAccess: { by: "global" },
    accessNote: { summary: WALL_LINK_PICKER_NOTE },
    ai: {
      label: "Search wall link systems",
      effect: "read",
      callAssistant: true,
      description:
        "Search the systems you could put on a wall link by name, one page at a time (query, limit, offset). Returns system ids and names; use it to find the ids for a wall link scope.",
    },
  })
    .input(SearchWallLinkSystemsInputSchema)
    .output(SearchWallLinkSystemsOutputSchema),

  listWallLinks: proc({
    userType: "user",
    access: [triageAccess.wallLinks],
    instanceAccess: { by: "global" },
    ai: {
      label: "List wall links",
      effect: "read",
      callAssistant: true,
      description:
        "List the wall links (anonymous kiosk URLs for Home or for one dashboard): name, view (home or dashboard), frozen scope (systems, teams or a dashboard id), expiry, last use and whether each is active, expired or revoked. Never returns the link secrets. For a dashboard link, find the dashboard with {{tool:dashboards.listDashboards}}.",
    },
  })
    .input(z.object({}).optional())
    .output(z.object({ wallLinks: z.array(WallLinkSchema) })),

  revokeWallLink: proc({
    userType: "user",
    access: [triageAccess.wallLinks],
    instanceAccess: { by: "global" },
    ai: {
      label: "Revoke wall link",
      effect: "destructive",
      names: {
        id: { noun: "wall link", read: { procedure: "listWallLinks", items: "wallLinks" } },
      },
      description:
        "Revoke a wall link by id from {{tool:triage.listWallLinks}}. Screens showing it go blank on their next refresh. Cannot be undone.",
    },
  })
    .input(RevokeWallLinkInputSchema)
    .output(RevokeWallLinkOutputSchema),

  getWallLinkSnapshot: proc({
    docs: {
      summary: "Read the wall snapshot for a wall link token (public)",
      description: "Anonymous kiosk read keyed by the secret token, sent in a POST body and never in a query string.",
      notes: [
        "The link must be active: a revoked or expired token is not served.",
      ],
    },
    operationType: "query",
    userType: "public",
    access: [triageAccess.wallView],
    instanceAccess: { by: "global" },
    accessNote: { summary: WALL_LINK_READ_NOTE },
    ai: {
      exclude:
        "Anonymous kiosk read keyed by a secret wall-link token. Agents read the same problems with system.issues.",
    },
  })
    // POST: the token travels in the body, never in a query string.
    .route({ method: "POST" })
    .input(GetWallLinkSnapshotInputSchema)
    .output(GetWallLinkSnapshotOutputSchema),
};

/** Typed client definition: `rpcApi.forPlugin(TriageApi)`. */
export const TriageApi = createClientDefinition({ plugin: pluginMetadata, contract: triageContract });
