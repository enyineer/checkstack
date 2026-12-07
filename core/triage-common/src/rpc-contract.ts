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
  GetMyTasksOutputSchema,
  OkOutputSchema,
  SnoozeSystemInputSchema,
  SnoozeSystemOutputSchema,
  SystemIdInputSchema,
} from "./schemas";

/**
 * The per-source gate shared by every issue read. Handler-enforced (it is a
 * graded, per-source decision over a DB-derived set), pinned by the behavioural
 * tests in `triage-backend/src/gate.test.ts`.
 */
const ISSUES_ACCESS_NOTE =
  "Each issue source is gated separately: a caller holding the source's global " +
  "read rule (or a service caller) sees every system it reports; a user or " +
  "application without it sees only the systems (or streams) its team grants " +
  "allow on the source's resource type; anyone else sees nothing from that " +
  "source, which is then listed in inaccessibleSources instead of read as clear.";

/** The AI tool name kept from the former hand-authored ai-backend tool. */
export const SYSTEM_ISSUES_TOOL_NAME = "system.issues";

/**
 * Triage RPC contract. `getIssues` is the one cross-system "what needs
 * attention" read behind Home, the system-page banner, nav badges, the favicon
 * and the `system.issues` AI tool.
 */
export const triageContract = {
  getIssues: proc({
    operationType: "query",
    userType: "authenticated",
    access: [triageAccess.issues],
    accessNote: { summary: ISSUES_ACCESS_NOTE },
    ai: {
      effect: "read",
      name: SYSTEM_ISSUES_TOOL_NAME,
      core: true,
      description:
        "Return all current system issues - failing health checks (one per check), breaching or at-risk SLOs, active anomalies, open incidents, active maintenances, dependency problems, log/metric/trace spikes and failed automation runs - grouped by system, worst first, in one call. Use this first whenever asked whether there are any issues, what is wrong, what is down, or for an overall health overview, before reaching for any per-domain tool. Optionally pass systemIds to narrow the answer; each must be a system UUID from {{tool:catalog.listSystems}}, not a name (a name matches nothing and looks like 'no issues'), so resolve a named system to its id first. Each system shows who acknowledged it, if anyone. The result lists `checkedSources`, plus `inaccessibleSources` (you lack permission to read these, so they were not checked and must not be reported as clear) and `failedSources` (errored). If either is non-empty, tell the operator those sources could not be checked.",
      projectResult: projectIssuesForModel,
    },
  })
    .input(GetIssuesInputSchema)
    .output(GetIssuesOutputSchema),

  getIssueCount: proc({
    operationType: "query",
    userType: "authenticated",
    access: [triageAccess.issues],
    accessNote: { summary: ISSUES_ACCESS_NOTE },
    ai: {
      exclude:
        "Badge counter for the navigation shell. Agents read the issues themselves with system.issues, which returns the same totals.",
    },
  })
    .input(GetIssueCountInputSchema)
    .output(GetIssueCountOutputSchema),

  acknowledgeSystem: proc({
    operationType: "mutation",
    userType: "user",
    access: [triageAccess.acknowledge],
    // PLAN.md M9: only people who can MANAGE the system may acknowledge it.
    instanceAccess: {
      parentScope: {
        resourceType: TRIAGE_SYSTEM_RESOURCE_TYPE,
        action: "manage",
        idParam: "systemId",
      },
    },
    ai: {
      effect: "mutate",
      description:
        "Acknowledge a system's current problems on Home so others see someone is on it. It is shared, does not silence notifications, and clears by itself when the system recovers or gets worse. Only acknowledge when the operator asks. Get the system id from {{tool:system.issues}} or {{tool:catalog.listSystems}}.",
    },
  })
    .input(AcknowledgeSystemInputSchema)
    .output(AcknowledgeSystemOutputSchema),

  unacknowledgeSystem: proc({
    operationType: "mutation",
    userType: "user",
    access: [triageAccess.acknowledge],
    instanceAccess: {
      parentScope: {
        resourceType: TRIAGE_SYSTEM_RESOURCE_TYPE,
        action: "manage",
        idParam: "systemId",
      },
    },
    ai: {
      effect: "mutate",
      description:
        "Remove the acknowledgement from a system on Home, so it shows as unhandled again. Get the system id from {{tool:system.issues}}.",
    },
  })
    .input(SystemIdInputSchema)
    .output(OkOutputSchema),

  snoozeSystem: proc({
    operationType: "mutation",
    userType: "user",
    access: [triageAccess.issues],
    ai: {
      effect: "mutate",
      description:
        "Hide a system from your own Home until a time (at most 7 days ahead, RFC 3339 with offset); it comes back early if it gets worse. Snooze is personal: nobody else's Home changes. Get the system id from {{tool:system.issues}}.",
    },
  })
    .input(SnoozeSystemInputSchema)
    .output(SnoozeSystemOutputSchema),

  unsnoozeSystem: proc({
    operationType: "mutation",
    userType: "user",
    access: [triageAccess.issues],
    ai: {
      effect: "mutate",
      description:
        "End your own snooze of a system so it shows on your Home again. Get the system id from {{tool:system.issues}}.",
    },
  })
    .input(SystemIdInputSchema)
    .output(OkOutputSchema),

  getMyTasks: proc({
    operationType: "query",
    userType: "user",
    access: [triageAccess.issues],
    accessNote: {
      summary:
        "Each task source is gated separately on its own global rule and the caller's team grants; a source the caller cannot read is listed in inaccessibleSources.",
    },
    ai: {
      effect: "read",
      description:
        "List the current user's tasks: maintenance starting within a day on their systems, open incidents waiting for an update, and recently failed automation runs.",
    },
  })
    .input(z.object({}).optional())
    .output(GetMyTasksOutputSchema),
};

export type TriageContract = typeof triageContract;

/** Typed client definition: `rpcApi.forPlugin(TriageApi)`. */
export const TriageApi = createClientDefinition(triageContract, pluginMetadata);
