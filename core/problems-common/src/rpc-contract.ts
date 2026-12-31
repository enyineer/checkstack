import { createClientDefinition, proc, ResourceIdSchema } from "@checkstack/common";
import { z } from "zod";
import {
  ActiveProblemSchema,
  ListActiveProblemsInputSchema,
  ListProblemsInputSchema,
  ListRecurringProblemsInputSchema,
  ListRecurringProblemsOutputSchema,
  ProblemCountsSchema,
  ProblemDetailSchema,
  ProblemKindInfoSchema,
  ProblemPageSchema,
  SetProblemResponderInputSchema,
  SetProblemResponderOutputSchema,
} from "./schemas";
import { problemsAccess } from "./access";
import { problemRetentionSettings } from "./retention-settings";
import { pluginMetadata } from "./plugin-metadata";

/**
 * Reads are authorized PER KIND in the handler (each kind declares its own
 * gate), so the procedures carry no access rule of their own and document the
 * handler-enforced filter with `accessNote`.
 */
const PER_KIND_ACCESS_NOTE =
  "Each problem is visible only when the caller passes its kind's read gate (for example read access on the problem's system for health problems, or the anomaly read rule AND system read for anomaly problems). The filter runs in the database before pagination, so totals count only readable problems.";

export const problemsContract = {
  listProblems: proc({
    userType: "authenticated",
    access: [],
    accessNote: { summary: PER_KIND_ACCESS_NOTE },
    docs: {
      summary: "List problems, newest first",
      description:
        "Problems are durable records of one thing going wrong (a failing health check, an anomaly, a disconnected satellite). By default lists the open, recovering and flapping ones. withoutSystem lists only problems not tied to a system. changedSince lists problems that changed at or after a time, where changed means: opened, closed (recovered), escalated to a higher severity, or started flapping (came back after closing) at or after that time.",
    },
    ai: {
      label: "List problems",
      effect: "read",
      callAssistant: true,
      callAssistantFirst: true,
      callAssistantNameLookup: {
        fact: "problem",
        variable: "problem.title",
        input: "search",
        items: "problems",
        id: "id",
        name: "title",
      },
      description:
        "List problems (things going wrong right now or recently): failing health checks, anomalies, missed (breached) SLOs, disconnected satellites and more. Default: open, recovering and flapping problems. Filter by state, kind (ids from {{tool:problems.listProblemKinds}}), systems (ids from {{tool:catalog.listSystems}}), environment, a since time for closed ones, withoutSystem for problems not tied to a system, and changedSince for problems that opened, recovered, escalated or started flapping since a time. Each row has the permalink href. A row with backfilled true already existed when Checkstack first saw it: call its openedAt \"first seen\", not when it started.",
    },
  })
    .input(ListProblemsInputSchema)
    .output(ProblemPageSchema),

  listRecurringProblems: proc({
    userType: "authenticated",
    access: [],
    accessNote: { summary: PER_KIND_ACCESS_NOTE },
    docs: {
      summary: "List problems that keep coming back",
      description:
        "Groups the problems that opened in the last N days by their key (the same check, anomaly or satellite) and lists the keys that opened at least minOpens times, most often first (ties: most recent first), at most 10. Each entry links to the most recent problem of that key. Only problems the caller can read are counted.",
    },
    ai: {
      label: "List recurring problems",
      effect: "read",
      callAssistant: true,
      description:
        "List the problems that keep coming back: keys (a failing check, an anomaly, a satellite) that opened a problem at least minOpens times in the last days (1 to 30), most often first, at most 10. Optionally narrow to systems (ids from {{tool:catalog.listSystems}}). Each row has the permalink of its most recent problem.",
    },
  })
    .route({ method: "POST" })
    .input(ListRecurringProblemsInputSchema)
    .output(ListRecurringProblemsOutputSchema),

  getProblem: proc({
    userType: "authenticated",
    access: [],
    accessNote: {
      summary:
        "Returns NOT_FOUND unless the caller passes the problem's kind read gate. Linked objects are shown only when the caller can also read them.",
    },
    docs: {
      summary: "Get one problem with its evidence, timeline and links",
      description:
        "The permalink view: what was known when it opened and when it closed, the latest evidence, the timeline, flap information, earlier occurrences of the same key and linked objects (incidents).",
    },
    ai: {
      label: "Get problem",
      effect: "read",
      callAssistant: true,
      callAssistantFirst: true,
      callAssistantFacts: { id: "problem" },
      description:
        "Get one problem by id: evidence at open and close, the timeline, how often it flapped, earlier occurrences and linked incidents. When backfilled is true, openedAt is when it was first seen (it started earlier). Find ids with {{tool:problems.listProblems}}.",
    },
  })
    .input(z.object({ id: ResourceIdSchema.describe("The problem id.") }))
    .output(ProblemDetailSchema),

  getProblemCounts: proc({
    userType: "authenticated",
    access: [],
    accessNote: { summary: PER_KIND_ACCESS_NOTE },
    docs: { summary: "Count open, recovering and flapping problems" },
    ai: {
      label: "Get problem counts",
      effect: "read",
      callAssistant: true,
      description:
        "Count the problems that are not over (open, recovering, flapping), optionally for some systems and an environment. Use it to answer how many open problems there are without listing them.",
    },
  })
    .route({ method: "POST" })
    .input(
      z.object({
        systemIds: z.array(ResourceIdSchema).max(500).optional().describe("Only these systems."),
        environmentId: ResourceIdSchema.nullable()
          .optional()
          .describe("An environment id (plus problems not tied to one), or null for only those."),
      }),
    )
    .output(ProblemCountsSchema),

  setProblemResponder: proc({
    userType: "authenticated",
    access: [problemsAccess.responder],
    instanceAccess: { by: "global" },
    accessNote: {
      summary:
        "Besides the assign-responders rule, the caller must pass the problem's kind read gate (the same decision as getProblem); otherwise the problem is reported as not found. Trusted services pass the gate.",
    },
    docs: {
      summary: "Set or clear who is handling a problem",
      description:
        "Records the person who is handling a problem (its responder), shown on the problem page and on Home. The new responder must be an existing user. A timeline entry records the change.",
      sideEffects: ["Adds a timeline entry to the problem."],
    },
    ai: {
      label: "Set problem responder",
      effect: "mutate",
      names: {
        id: { noun: "problem", read: { procedure: "getProblem", args: { id: "$id" }, label: "{current.title}" } },
      },
      description:
        "Set (or clear with userId null) the responder of a problem: the person handling it. Only when the operator asks. Find problems with {{tool:problems.listProblems}} and users with {{tool:auth.searchUsers}}. onlyIfUnset keeps an existing responder.",
    },
  })
    .input(SetProblemResponderInputSchema)
    .output(SetProblemResponderOutputSchema),

  listProblemKinds: proc({
    userType: "authenticated",
    access: [],
    docs: { summary: "List the kinds of problems this instance can raise" },
    ai: {
      label: "List problem kinds",
      effect: "read",
      callAssistant: true,
      description:
        "List the kinds of problems the installed plugins can raise on this instance (health check failing, anomaly, missed SLO, ...), with each kind's id, description and default recovery time.",
    },
  }).output(z.array(ProblemKindInfoSchema)),

  listActiveProblems: proc({
    userType: "service",
    operationType: "query",
    access: [],
    docs: {
      summary: "List the problems that are not over (service only)",
      description:
        "What on-call paging works from: whether a problem is still there, whether it is silenced, and which time it came back. Give problem ids, or page through every problem of a system in id order, up to 500 at a time, with afterId.",
    },
  })
    .route({ method: "POST" })
    .input(ListActiveProblemsInputSchema)
    .output(z.array(ActiveProblemSchema)),

  listLinkedProblems: proc({
    userType: "authenticated",
    access: [],
    accessNote: {
      summary:
        "Returns nothing unless the caller can read the linked object (the link type's own gate); each problem is then filtered by its kind's read gate.",
    },
    docs: { summary: "List problems linked to an object, such as an incident" },
    ai: {
      label: "List linked problems",
      effect: "read",
      callAssistant: true,
      description:
        "List the problems linked to an object, for example the problems behind an incident (linkTypeId incident.incident and the incident id).",
    },
  })
    .input(
      z.object({
        linkTypeId: ResourceIdSchema.describe("The link type, e.g. incident.incident."),
        objectId: ResourceIdSchema.describe("The linked object's id."),
      }),
    )
    .output(ProblemPageSchema),

  // Retention get / update procedures come from `problemRetentionSettings`.
  ...problemRetentionSettings.procedures,
};

export const ProblemsApi = createClientDefinition({ plugin: pluginMetadata, contract: problemsContract });
