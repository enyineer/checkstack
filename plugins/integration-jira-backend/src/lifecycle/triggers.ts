/**
 * Jira issue-lifecycle automation triggers.
 *
 * ONE hook (`issueChangedHook`) carries every observed change of a watched
 * issue - emitted by the poller after diffing against the stored snapshot. The
 * five triggers below all back onto that hook and differ only in their
 * `evaluateConfig` gate, which decides per automation (with that automation's
 * structured filter) whether the change is relevant:
 *
 *   - issue_created          a new issue that matches the filter
 *   - issue_updated          a tracked change on an issue that matched before
 *                            AND still matches (changes that make it start /
 *                            stop matching fire matched / unmatched instead)
 *   - issue_matched          the issue STARTED matching (created matching, or
 *                            e.g. a label / component was added)
 *   - issue_unmatched        the issue STOPPED matching (label / component
 *                            removed, closed when `excludeDone` is set, moved
 *                            to another project, or deleted)
 *   - issue_status_changed   a status transition on a matching issue
 *   - issue_deleted          a matching issue was deleted
 *   - issue_lifecycle        ONE trigger for the whole lifecycle: fires on
 *                            matched / updated / unmatched and tells the run
 *                            which via `trigger.payload.lifecycle`
 *                            (`opened` / `updated` / `closed`) - configure the
 *                            filter once instead of on three triggers
 *
 * `issue_matched` + `issue_unmatched` form a lifecycle pair: put both in ONE
 * automation, create an incident on the first and resolve it on the second -
 * the per-issue `contextKey` scopes the incident artifact to the issue.
 */
import { z } from "zod";
import { defineTrigger, type DefinedTrigger } from "@checkstack/automation-backend-api";
import { jiraAccess, pluginMetadata } from "@checkstack/integration-jira-common";
import { JIRA_PROVIDER_QUALIFIED_ID } from "../provider";
import {
  issueChangesSchema,
  issueSnapshotSchema,
  JIRA_STATUS_CATEGORIES,
  JIRA_STATUS_CATEGORY_LABELS,
} from "./issue-snapshot";
import { field, defineHook, Versioned } from "@checkstack/common";
import {
  issueFilterConfigSchema,
  issueFilterFields,
  matchesIssueFilter,
  type IssueFilter,
} from "./issue-filter";

// ─── Payload + hook ─────────────────────────────────────────────────────

export const issueChangedPayloadSchema = z.object({
  event: z
    .enum(["created", "updated", "deleted"])
    .describe(
      "created = first seen after it was created; updated = a tracked field changed; deleted = the issue no longer exists (or the connection can no longer see it)",
    ),
  connectionId: z.string().describe("Jira connection the issue was observed on"),
  contextKey: z
    .string()
    .describe(
      "Per-issue key (`<connectionId>:<issueKey>`) scoping artifacts and waits to this issue. When a move to another project made the issue stop matching, it still names the key the issue had while it matched",
    ),
  issueKey: z.string().describe("Issue key, e.g. OPS-123"),
  issueUrl: z.string().describe("Browser URL of the issue"),
  projectKey: z.string().describe("Project key"),
  summary: z.string().describe("Issue summary"),
  status: z.string().describe("Current status name"),
  issue: issueSnapshotSchema.describe(
    "The issue as it is now (for a deleted issue: its last known state)",
  ),
  previous: issueSnapshotSchema
    .nullable()
    .describe("The issue as of the previous poll (null for a newly created issue)"),
  changes: issueChangesSchema.describe("What changed since the previous poll"),
});

export type IssueChangedPayload = z.infer<typeof issueChangedPayloadSchema>;

export const ISSUE_LIFECYCLE_PHASES = ["opened", "updated", "closed"] as const;
export type IssueLifecyclePhase = (typeof ISSUE_LIFECYCLE_PHASES)[number];

/** Payload of `issue_lifecycle`: the shared payload plus the phase. */
export const issueLifecyclePayloadSchema = issueChangedPayloadSchema.extend({
  lifecycle: z
    .enum(ISSUE_LIFECYCLE_PHASES)
    .describe(
      "opened = the issue started matching the filter; updated = it changed while matching; closed = it stopped matching (label/component removed, closed with 'exclude Done', moved, or deleted)",
    ),
});

export const issueChangedHook = defineHook({
  plugin: pluginMetadata, id: "issue.changed",
  version: 1,
  description: "The poller observed a change of a watched Jira issue.",
  // Plumbing between the poller and this plugin's own triggers; automations
  // consume it through the `issue_*` triggers below.
  internal: true,
  payload: issueChangedPayloadSchema,
});

export function buildIssueContextKey({
  connectionId,
  issueKey,
}: {
  connectionId: string;
  issueKey: string;
}): string {
  return `${connectionId}:${issueKey}`;
}

// ─── Config schemas ─────────────────────────────────────────────────────

const updatedConfigSchema = issueFilterConfigSchema.extend({
  changedField: field
    .enum(
      [
        "any",
        "labels",
        "components",
        "status",
        "summary",
        "priority",
        "assignee",
        "issueType",
        "project",
      ],
      {
        labels: {
          any: "Any field",
          labels: "Labels",
          components: "Components",
          status: "Status",
          summary: "Summary",
          priority: "Priority",
          assignee: "Assignee",
          issueType: "Issue type",
          project: "Project",
        },
      },
    )
    .default("any")
    .describe("Only fire when this field changed")
    .meta({ title: "Changed field" }),
});

const statusChangedConfigSchema = z.object({
  ...issueFilterFields,
  toStatusCategory: field
    .enum(["any", ...JIRA_STATUS_CATEGORIES], {
      labels: { any: "Any status category", ...JIRA_STATUS_CATEGORY_LABELS },
    })
    .default("any")
    .describe(
      "Only fire when the issue moved INTO this status category (done = closed / resolved)",
    )
    .meta({ title: "To status category" }),
  toStatus: z
    .string()
    .max(255)
    .optional()
    .describe('Only fire when the new status has exactly this name (e.g. "Closed")')
    .meta({ title: "To status" }),
});

// ─── Gates (pure; exported for tests) ───────────────────────────────────

/**
 * Parse the stored config with the trigger's schema (applies defaults) and
 * check it targets the payload's connection. A half-filled / invalid config
 * never fires.
 */
function parseFor<T extends { connectionId: string }>({
  schema,
  config,
  payload,
}: {
  schema: z.ZodType<T>;
  config: unknown;
  payload: IssueChangedPayload;
}): T | undefined {
  const parsed = schema.safeParse(config ?? {});
  if (!parsed.success) return undefined;
  if (parsed.data.connectionId !== payload.connectionId) return undefined;
  return parsed.data;
}

const matchesNow = (payload: IssueChangedPayload, filter: IssueFilter) =>
  matchesIssueFilter({ issue: payload.issue, filter });

const matchedBefore = (payload: IssueChangedPayload, filter: IssueFilter) =>
  payload.previous !== null &&
  matchesIssueFilter({ issue: payload.previous, filter });

/**
 * Whether this event is scoped to the issue's current key. A move to another
 * project arrives twice (see `emitChange` in the poller): under the old key,
 * which only "stopped matching" may take, and under the new one, which is for
 * everything else.
 */
const scopedToCurrentKey = ({ contextKey, connectionId, issueKey }: IssueChangedPayload) =>
  contextKey === buildIssueContextKey({ connectionId, issueKey });

const scopedToPreviousKey = ({ contextKey, connectionId, previous }: IssueChangedPayload) =>
  previous !== null &&
  contextKey === buildIssueContextKey({ connectionId, issueKey: previous.issueKey });

export function isIssueCreated(payload: IssueChangedPayload, config: unknown): boolean {
  const filter = parseFor({ schema: issueFilterConfigSchema, config, payload });
  return !!filter && payload.event === "created" && matchesNow(payload, filter);
}

export function isIssueUpdated(payload: IssueChangedPayload, config: unknown): boolean {
  const filter = parseFor({ schema: updatedConfigSchema, config, payload });
  if (!filter || payload.event !== "updated" || !scopedToCurrentKey(payload)) return false;
  // Only changes WHILE matching: a change that makes the issue start or stop
  // matching is reported by issue_matched / issue_unmatched, so a lifecycle
  // automation never sees "opened" and "updated" for the same edit.
  if (!matchedBefore(payload, filter) || !matchesNow(payload, filter)) return false;
  return (
    filter.changedField === "any" ||
    payload.changes.fields.includes(filter.changedField)
  );
}

export function isIssueMatched(payload: IssueChangedPayload, config: unknown): boolean {
  const filter = parseFor({ schema: issueFilterConfigSchema, config, payload });
  if (!filter || payload.event === "deleted" || !scopedToCurrentKey(payload)) return false;
  if (!matchesNow(payload, filter)) return false;
  if (payload.event === "created") return true;
  // A previously-unseen (pre-baseline) issue has no previous snapshot: we
  // can't tell whether it ALREADY matched, so we don't claim a transition.
  return payload.previous !== null && !matchedBefore(payload, filter);
}

export function isIssueUnmatched(payload: IssueChangedPayload, config: unknown): boolean {
  const filter = parseFor({ schema: issueFilterConfigSchema, config, payload });
  if (!filter || !scopedToPreviousKey(payload) || !matchedBefore(payload, filter)) return false;
  // A deleted issue stops matching by definition (its last state is in both
  // `issue` and `previous`).
  return payload.event === "deleted" || !matchesNow(payload, filter);
}

export function isIssueDeleted(payload: IssueChangedPayload, config: unknown): boolean {
  const filter = parseFor({ schema: issueFilterConfigSchema, config, payload });
  return !!filter && payload.event === "deleted" && matchesNow(payload, filter);
}

export function isIssueStatusChanged(
  payload: IssueChangedPayload,
  config: unknown,
): boolean {
  const filter = parseFor({ schema: statusChangedConfigSchema, config, payload });
  if (!filter || payload.event !== "updated" || !scopedToCurrentKey(payload)) return false;
  if (!payload.changes.statusChanged && !payload.changes.statusCategoryChanged) {
    return false;
  }
  if (!matchesNow(payload, filter)) return false;
  if (
    filter.toStatusCategory !== "any" &&
    payload.issue.statusCategory !== filter.toStatusCategory
  ) {
    return false;
  }
  const toStatus = filter.toStatus?.trim();
  if (toStatus && toStatus.toLowerCase() !== payload.issue.status.toLowerCase()) {
    return false;
  }
  return true;
}

/**
 * The lifecycle phase this change represents for ONE automation's filter, or
 * undefined when it is irrelevant to it. The three phases are disjoint (see
 * the individual gates), so a change maps to at most one.
 */
export function issueLifecyclePhase(
  payload: IssueChangedPayload,
  config: unknown,
): IssueLifecyclePhase | undefined {
  if (isIssueMatched(payload, config)) return "opened";
  if (isIssueUnmatched(payload, config)) return "closed";
  const asUpdated =
    config !== null && typeof config === "object"
      ? { ...(config as Record<string, unknown>), changedField: "any" }
      : config;
  if (isIssueUpdated(payload, asUpdated)) return "updated";
  return undefined;
}

// ─── Trigger definitions ────────────────────────────────────────────────

const shared = {
  category: "Jira",
  payloadSchema: issueChangedPayloadSchema,
  hook: issueChangedHook,
  contextKey: ({ payload }: { payload: IssueChangedPayload }) =>
    payload.contextKey,
  contextKeyLabel: "issue",
  connectionProviderId: JIRA_PROVIDER_QUALIFIED_ID,
  // The payload is read with the connection's credentials, like the results of
  // the search action.
  requiredAccessRules: [jiraAccess.searchIssues],
} as const;

export const JIRA_ISSUE_TRIGGER_IDS = {
  created: "issue_created",
  updated: "issue_updated",
  matched: "issue_matched",
  unmatched: "issue_unmatched",
  statusChanged: "issue_status_changed",
  deleted: "issue_deleted",
  lifecycle: "issue_lifecycle",
} as const;

/** Fully-qualified event ids of every lifecycle trigger (for the watch set). */
export const JIRA_ISSUE_TRIGGER_EVENT_IDS = Object.values(
  JIRA_ISSUE_TRIGGER_IDS,
).map((id) => `${pluginMetadata.pluginId}.${id}`);

export function createJiraIssueTriggers(): DefinedTrigger[] {
  const created = defineTrigger({
    ...shared,
    id: JIRA_ISSUE_TRIGGER_IDS.created,
    label: "Jira issue created",
    description:
      "Fires when a new issue is created in the Jira project and matches the optional component / label filter.",
    icon: "FilePlus",
    config: new Versioned({ version: 1, schema: issueFilterConfigSchema }),
    evaluateConfig: ({ payload, config }) => isIssueCreated(payload, config),
  });

  const updated = defineTrigger({
    ...shared,
    id: JIRA_ISSUE_TRIGGER_IDS.updated,
    label: "Jira issue updated",
    description:
      "Fires when a tracked field (labels, components, status, summary, priority, assignee, type) changes on an issue that matched the filter before and still does. A change that makes it start or stop matching fires 'Started / Stopped Matching' instead.",
    icon: "FilePen",
    config: new Versioned({ version: 1, schema: updatedConfigSchema }),
    evaluateConfig: ({ payload, config }) => isIssueUpdated(payload, config),
  });

  const matched = defineTrigger({
    ...shared,
    id: JIRA_ISSUE_TRIGGER_IDS.matched,
    label: "Jira issue started matching",
    description:
      "Fires when an issue starts matching the filter: it was created matching, or a label / component was added (or it was reopened, with 'exclude Done'). Pair with 'Stopped Matching' to build a lifecycle.",
    icon: "LogIn",
    config: new Versioned({ version: 1, schema: issueFilterConfigSchema }),
    evaluateConfig: ({ payload, config }) => isIssueMatched(payload, config),
  });

  const unmatched = defineTrigger({
    ...shared,
    id: JIRA_ISSUE_TRIGGER_IDS.unmatched,
    label: "Jira issue stopped matching",
    description:
      "Fires when an issue that matched the filter no longer does: a label / component was removed, it was closed (with 'exclude Done'), moved to another project, or deleted.",
    icon: "LogOut",
    config: new Versioned({ version: 1, schema: issueFilterConfigSchema }),
    evaluateConfig: ({ payload, config }) => isIssueUnmatched(payload, config),
  });

  const statusChanged = defineTrigger({
    ...shared,
    id: JIRA_ISSUE_TRIGGER_IDS.statusChanged,
    label: "Jira issue status changed",
    description:
      "Fires when a matching issue transitions to another status, optionally only into a given status or status category (e.g. Done).",
    icon: "ArrowRightLeft",
    config: new Versioned({ version: 1, schema: statusChangedConfigSchema }),
    evaluateConfig: ({ payload, config }) => isIssueStatusChanged(payload, config),
  });

  const deleted = defineTrigger({
    ...shared,
    id: JIRA_ISSUE_TRIGGER_IDS.deleted,
    label: "Jira issue deleted",
    description:
      "Fires when an issue that matched the filter was deleted (or the connection's account can no longer see it). Detected within about 10 minutes.",
    icon: "Trash",
    config: new Versioned({ version: 1, schema: issueFilterConfigSchema }),
    evaluateConfig: ({ payload, config }) => isIssueDeleted(payload, config),
  });

  const lifecycle = defineTrigger({
    ...shared,
    id: JIRA_ISSUE_TRIGGER_IDS.lifecycle,
    label: "Jira issue lifecycle",
    description:
      "One trigger for the whole life of an issue: starts when it first matches your filter (opened), when it changes (updated) and when it no longer matches (closed, moved or deleted).",
    icon: "RefreshCw",
    payloadSchema: issueLifecyclePayloadSchema,
    config: new Versioned({ version: 1, schema: issueFilterConfigSchema }),
    evaluateConfig: ({ payload, config }) =>
      issueLifecyclePhase(payload, config) !== undefined,
    projectPayload: ({ payload, config }) => ({
      ...payload,
      lifecycle: issueLifecyclePhase(payload, config),
    }),
  });

  return [
    lifecycle,
    created,
    updated,
    matched,
    unmatched,
    statusChanged,
    deleted,
  ];
}
