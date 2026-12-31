/**
 * Normalized, diffable view of a Jira issue for the issue-lifecycle triggers.
 *
 * The poller stores one snapshot per (connection, issue) and compares the
 * freshly fetched issue against it to derive WHAT changed (labels added /
 * removed, components, status). Everything here is pure.
 */
import { z } from "zod";

/** Jira's three status categories (`statusCategory.key`). */
export const JIRA_STATUS_CATEGORIES = ["new", "indeterminate", "done"] as const;
export type JiraStatusCategory = (typeof JIRA_STATUS_CATEGORIES)[number];

/** What Jira's UI calls each status category (the picker labels). */
export const JIRA_STATUS_CATEGORY_LABELS: Readonly<
  Record<JiraStatusCategory, { label: string; description: string }>
> = {
  new: { label: "To do", description: "new: work that has not started" },
  indeterminate: { label: "In progress", description: "indeterminate: work under way" },
  done: { label: "Done", description: "done: closed or resolved" },
};

export const issueSnapshotSchema = z.object({
  issueId: z.string().describe("Jira's internal numeric issue id"),
  issueKey: z.string().describe("Issue key, e.g. OPS-123"),
  projectKey: z.string().describe("Project key, e.g. OPS"),
  summary: z.string().describe("Issue summary"),
  status: z.string().describe("Current status name, e.g. In Progress"),
  statusCategory: z
    .enum(JIRA_STATUS_CATEGORIES)
    .describe("Status category: new = To Do, indeterminate = In Progress, done = Done"),
  issueType: z.string().describe("Issue type name, e.g. Bug"),
  priority: z.string().optional().describe("Priority name"),
  assignee: z.string().optional().describe("Assignee display name"),
  labels: z.array(z.string()).describe("Labels (German UI: Stichwörter)"),
  components: z.array(z.string()).describe("Component names"),
  createdAt: z.string().describe("ISO timestamp the issue was created"),
  updatedAt: z.string().describe("ISO timestamp of the issue's last update"),
});

export type IssueSnapshot = z.infer<typeof issueSnapshotSchema>;

/** Raw shape of an issue as returned by Jira's search endpoints. */
const rawIssueSchema = z.object({
  id: z.string(),
  key: z.string(),
  fields: z.object({
    summary: z.string().nullish(),
    status: z
      .object({
        name: z.string().nullish(),
        statusCategory: z.object({ key: z.string().nullish() }).nullish(),
      })
      .nullish(),
    labels: z.array(z.string()).nullish(),
    components: z.array(z.object({ name: z.string() })).nullish(),
    issuetype: z.object({ name: z.string().nullish() }).nullish(),
    priority: z.object({ name: z.string().nullish() }).nullish(),
    assignee: z.object({ displayName: z.string().nullish() }).nullish(),
    created: z.string().nullish(),
    updated: z.string().nullish(),
  }),
});

/**
 * Jira serializes offsets without a colon (`2024-01-15T10:30:00.000+0100`),
 * which not every JS engine's `Date` parser accepts. Insert the colon and
 * normalize to an ISO UTC string. Returns undefined for unparseable input.
 */
export function parseJiraTimestamp(raw: string | null | undefined): string | undefined {
  if (!raw) return undefined;
  const normalized = raw.replace(/([+-]\d{2})(\d{2})$/, "$1:$2");
  const ms = Date.parse(normalized);
  return Number.isNaN(ms) ? undefined : new Date(ms).toISOString();
}

function toStatusCategory(key: string | null | undefined): JiraStatusCategory {
  return key === "new" || key === "done" ? key : "indeterminate";
}

/** Project key from an issue key (`OPS-12` -> `OPS`). */
function projectKeyOf(issueKey: string): string {
  const dash = issueKey.lastIndexOf("-");
  return dash > 0 ? issueKey.slice(0, dash) : issueKey;
}

/**
 * Normalize a raw Jira search hit into a snapshot. Returns undefined when the
 * object is not a recognizable issue (defensive against API drift; the poller
 * skips such rows rather than failing the whole page).
 */
export function normalizeJiraIssue(raw: unknown): IssueSnapshot | undefined {
  const parsed = rawIssueSchema.safeParse(raw);
  if (!parsed.success) return undefined;
  const { id, key, fields } = parsed.data;
  const updatedAt = parseJiraTimestamp(fields.updated);
  const createdAt = parseJiraTimestamp(fields.created);
  if (!updatedAt || !createdAt) return undefined;
  return {
    issueId: id,
    issueKey: key,
    projectKey: projectKeyOf(key),
    summary: fields.summary ?? "",
    status: fields.status?.name ?? "",
    statusCategory: toStatusCategory(fields.status?.statusCategory?.key),
    issueType: fields.issuetype?.name ?? "",
    priority: fields.priority?.name ?? undefined,
    assignee: fields.assignee?.displayName ?? undefined,
    labels: [...new Set(fields.labels)].toSorted(),
    components: [...new Set((fields.components ?? []).map((c) => c.name))].toSorted(),
    createdAt,
    updatedAt,
  };
}

export const issueChangesSchema = z.object({
  labelsAdded: z.array(z.string()).describe("Labels added since the previous poll"),
  labelsRemoved: z.array(z.string()).describe("Labels removed since the previous poll"),
  componentsAdded: z.array(z.string()).describe("Components added"),
  componentsRemoved: z.array(z.string()).describe("Components removed"),
  statusChanged: z.boolean().describe("True when the status changed"),
  statusCategoryChanged: z.boolean().describe("True when the status category changed"),
  summaryChanged: z.boolean().describe("True when the summary changed"),
  fields: z
    .array(z.string())
    .describe("Names of the tracked fields that changed (labels, components, status, summary, priority, assignee, issueType, project)"),
});

export type IssueChanges = z.infer<typeof issueChangesSchema>;

/** Case-insensitive set difference `a \ b`, preserving `a`'s spelling. */
function difference(a: ReadonlyArray<string>, b: ReadonlyArray<string>): string[] {
  const lowerB = new Set(b.map((v) => v.toLowerCase()));
  return a.filter((v) => !lowerB.has(v.toLowerCase()));
}

/**
 * Diff two snapshots of the same issue. With no previous snapshot (a newly
 * seen issue) every current label/component counts as "added" and nothing as
 * changed otherwise.
 */
export function diffSnapshots({
  previous,
  current,
}: {
  previous: IssueSnapshot | undefined;
  current: IssueSnapshot;
}): IssueChanges {
  if (!previous) {
    return {
      labelsAdded: [...current.labels],
      labelsRemoved: [],
      componentsAdded: [...current.components],
      componentsRemoved: [],
      statusChanged: false,
      statusCategoryChanged: false,
      summaryChanged: false,
      fields: [],
    };
  }
  const labelsAdded = difference(current.labels, previous.labels);
  const labelsRemoved = difference(previous.labels, current.labels);
  const componentsAdded = difference(current.components, previous.components);
  const componentsRemoved = difference(previous.components, current.components);
  const statusChanged = previous.status !== current.status;
  const statusCategoryChanged = previous.statusCategory !== current.statusCategory;
  const summaryChanged = previous.summary !== current.summary;

  const fields: string[] = [];
  if (labelsAdded.length > 0 || labelsRemoved.length > 0) fields.push("labels");
  if (componentsAdded.length > 0 || componentsRemoved.length > 0) fields.push("components");
  if (statusChanged || statusCategoryChanged) fields.push("status");
  if (summaryChanged) fields.push("summary");
  if (previous.priority !== current.priority) fields.push("priority");
  if (previous.assignee !== current.assignee) fields.push("assignee");
  if (previous.issueType !== current.issueType) fields.push("issueType");
  // Moved to another project (the key changes with it).
  if (previous.projectKey !== current.projectKey) fields.push("project");

  return {
    labelsAdded,
    labelsRemoved,
    componentsAdded,
    componentsRemoved,
    statusChanged,
    statusCategoryChanged,
    summaryChanged,
    fields,
  };
}
