/**
 * The structured issue filter shared by every Jira issue-lifecycle trigger:
 * a connection + project, plus optional components and labels ("Stichwörter").
 *
 * The filter is evaluated per automation against BOTH the previous and the
 * current issue snapshot, which is what lets the platform derive lifecycle
 * transitions ("started matching" / "stopped matching") without the operator
 * writing any expression.
 */
import { z } from "zod";
import { configString } from "@checkstack/backend-api";
import { field } from "@checkstack/common";
import { JIRA_RESOLVERS } from "../provider";
import type { IssueSnapshot } from "./issue-snapshot";

export const issueFilterFields = {
  connectionId: configString({
    "x-options-resolver": JIRA_RESOLVERS.CONNECTION_OPTIONS,
  })
    .max(200)
    .describe("The Jira connection to watch through")
    .meta({ title: "Jira connection" }),
  projectKey: configString({
    "x-options-resolver": JIRA_RESOLVERS.PROJECT_OPTIONS,
    "x-depends-on": ["connectionId"],
    "x-searchable": true,
  })
    .max(200)
    .describe("The project whose issues are watched")
    .meta({ title: "Project" }),
  components: z
    .array(
      z.object({
        name: configString({
          "x-options-resolver": JIRA_RESOLVERS.COMPONENT_OPTIONS,
          "x-depends-on": ["connectionId", "projectKey"],
          "x-searchable": true,
        })
          .max(200)
          .describe("A component of the project")
          .meta({ title: "Component" }),
      }),
    )
    .max(100)
    .optional()
    .describe(
      "Only issues with at least one of these components. Leave empty to match any component.",
    )
    .meta({ title: "Components" }),
  labels: z
    .array(
      z.object({
        label: z
          .string()
          .min(1)
          .max(255)
          .describe("A Jira label, e.g. checkstack")
          .meta({ title: "Label" }),
      }),
    )
    .max(100)
    .optional()
    .describe(
      "Only issues carrying these labels (German Jira UI: Stichwörter). Leave empty to match any labels.",
    )
    .meta({ title: "Labels" }),
  labelMatch: field
    .enum(["any", "all"], {
      labels: {
        any: { label: "Any label", description: "The issue carries at least one of the labels." },
        all: { label: "All labels", description: "The issue carries every label." },
      },
    })
    .default("any")
    .describe("With several labels: match issues carrying ANY of them, or ALL of them")
    .meta({ title: "Label match" }),
} as const;

/** Exclude issues in a Done status category from matching. */
const excludeDoneField = z
  .boolean()
  .default(false)
  .describe(
    "Treat issues in a Done status as NOT matching. Closing an issue then counts as it stopping to match.",
  )
  .meta({ title: "Exclude done issues" });

/** Filter config of the created / updated / matched / unmatched triggers. */
export const issueFilterConfigSchema = z.object({
  ...issueFilterFields,
  excludeDone: excludeDoneField,
});

export type IssueFilterConfig = z.infer<typeof issueFilterConfigSchema>;

/**
 * The subset of a filter `matchesIssueFilter` needs. Every trigger config
 * (including the status-changed one, which has no `excludeDone`) satisfies it.
 */
export interface IssueFilter {
  projectKey: string;
  components?: Array<{ name: string }>;
  labels?: Array<{ label: string }>;
  labelMatch?: "any" | "all";
  excludeDone?: boolean;
}

const lower = (value: string) => value.trim().toLowerCase();

/**
 * Does `issue` satisfy `filter`? Comparisons are case-insensitive (Jira
 * treats label / component lookups case-insensitively in JQL, and operators
 * type labels by hand). Empty component / label lists match anything.
 */
export function matchesIssueFilter({
  issue,
  filter,
}: {
  issue: IssueSnapshot;
  filter: IssueFilter;
}): boolean {
  if (lower(issue.projectKey) !== lower(filter.projectKey)) return false;

  if (filter.excludeDone && issue.statusCategory === "done") return false;

  const wantedComponents = (filter.components ?? [])
    .map((c) => lower(c.name))
    .filter((c) => c.length > 0);
  if (wantedComponents.length > 0) {
    const have = new Set(issue.components.map((c) => lower(c)));
    if (!wantedComponents.some((c) => have.has(c))) return false;
  }

  const wantedLabels = (filter.labels ?? [])
    .map((l) => lower(l.label))
    .filter((l) => l.length > 0);
  if (wantedLabels.length > 0) {
    const have = new Set(issue.labels.map((l) => lower(l)));
    const pass =
      filter.labelMatch === "all"
        ? wantedLabels.every((l) => have.has(l))
        : wantedLabels.some((l) => have.has(l));
    if (!pass) return false;
  }

  return true;
}

/**
 * Lenient extraction of the (connection, project) pair a stored trigger
 * config watches. Used to build the poller's watch set; a malformed or
 * half-filled config (editor draft) yields undefined and is ignored.
 */
const watchKeySchema = z.object({
  connectionId: z.string().min(1),
  projectKey: z.string().min(1),
});

export function extractWatchKey(
  config: unknown,
): { connectionId: string; projectKey: string } | undefined {
  const parsed = watchKeySchema.safeParse(config);
  if (!parsed.success) return undefined;
  return {
    connectionId: parsed.data.connectionId,
    projectKey: parsed.data.projectKey.trim().toUpperCase(),
  };
}
