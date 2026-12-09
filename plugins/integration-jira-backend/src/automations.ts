/**
 * Jira artifact type + actions registered with the Automation platform.
 *
 * The `jira.issue` artifact type represents an issue created by an
 * upstream `jira.create_issue` action so a downstream
 * `jira.transition_issue` or `jira.add_comment` can reach it without
 * the operator pasting the issue key — this is the "close-Jira-on-
 * incident-resolve" showcase flow.
 */
import { z } from "zod";
import { configString, Versioned, type Logger } from "@checkstack/backend-api";
import {
  dryRunPlan,
  dryRunProblems,
  redactHeaders,
  type ActionDefinition,
  type ArtifactTypeDefinition,
} from "@checkstack/automation-backend";
import {
  connectionStoreRef,
  type ConnectionStore,
} from "@checkstack/integration-backend";
import { extractErrorMessage, qualifyAccessRuleId } from "@checkstack/common";
import {
  jiraAccess,
  pluginMetadata,
} from "@checkstack/integration-jira-common";

import {
  buildSearchJql,
  createJiraClientFromConfig,
  DEFAULT_SEARCH_MAX_RESULTS,
} from "./jira-client";
import {
  buildCommentRequest,
  buildCreateIssueRequest,
  buildSearchRequest,
  buildTransitionRequest,
  type JiraRequestPlan,
} from "./jira-requests";
import type { JiraAuthMode } from "./provider";
import { buildAdditionalFields } from "./additional-fields";
import type { JiraConnectionConfig } from "./provider";
import { JIRA_RESOLVERS, JIRA_PROVIDER_QUALIFIED_ID } from "./provider";

// ─── jira.issue artifact type ──────────────────────────────────────────

const jiraIssueDataSchema = z.object({
  issueKey: z.string().describe("e.g. PROJ-123"),
  projectKey: z.string(),
  issueUrl: z.string().url(),
  id: z.string().describe("Jira's numeric internal id"),
  status: z.string().optional().describe("Status name at creation time"),
});

export const jiraIssueArtifactType: ArtifactTypeDefinition<
  z.infer<typeof jiraIssueDataSchema>
> = {
  id: "issue",
  displayName: "Jira issue",
  description: "A Jira ticket created by an upstream action",
  schema: jiraIssueDataSchema,
};

// ─── jira.issue_search artifact type ───────────────────────────────────

const jiraIssueSearchHitSchema = z.object({
  key: z.string().describe("e.g. PROJ-123"),
  url: z.string().url(),
  status: z.string().optional().describe("Current status name"),
  summary: z.string().optional().describe("Issue summary"),
});

const jiraIssueSearchDataSchema = z.object({
  found: z.boolean().describe("True when at least one issue matched"),
  count: z.number().describe("Total number of matching issues"),
  issues: z
    .array(jiraIssueSearchHitSchema)
    .describe("Matching issues (capped by the action's maxResults)"),
  firstIssueKey: z
    .string()
    .optional()
    .describe("Key of the first match, if any"),
});

/**
 * Result of a read-only `search_issues` lookup. A downstream `choose` /
 * `condition_guard` can gate creation on the BARE expression
 * `artifacts.<actionId>.issue_search.found != true` (a `when` / `condition` is
 * an expression — reference the field directly, no `{{ }}`) so an automation
 * does not file a duplicate ticket.
 */
export const jiraIssueSearchArtifactType: ArtifactTypeDefinition<
  z.infer<typeof jiraIssueSearchDataSchema>
> = {
  id: "issue_search",
  displayName: "Jira issue search",
  description: "Result of a read-only Jira issue lookup",
  schema: jiraIssueSearchDataSchema,
};

// ─── Action configs ────────────────────────────────────────────────────

/**
 * Per-row schema for the additional-field mappings the operator can
 * attach to a `jira.create_issue` action. The
 * editor pops the field-options dropdown driven by
 * `JIRA_RESOLVERS.FIELD_OPTIONS` (which depends on `projectKey` +
 * `issueTypeId`).
 *
 * Templates are rendered by the dispatch engine before `execute` runs,
 * so `value` is the already-resolved string at execution time.
 */
const jiraFieldMappingSchema = z.object({
  fieldKey: configString({
    "x-options-resolver": JIRA_RESOLVERS.FIELD_OPTIONS,
    "x-depends-on": ["connectionId", "projectKey", "issueTypeId"],
    "x-searchable": true,
  })
    .min(1)
    .max(255)
    .describe("Jira field"),
  value: configString({ "x-editor-types": ["raw"] })
    .max(32_768)
    .describe("Field value"),
});

export const jiraCreateIssueConfigSchema = z.object({
  connectionId: configString({
    "x-options-resolver": JIRA_RESOLVERS.CONNECTION_OPTIONS,
  })
    .min(1)
    .max(128)
    .describe("Jira connection"),
  projectKey: configString({
    "x-options-resolver": JIRA_RESOLVERS.PROJECT_OPTIONS,
    "x-depends-on": ["connectionId"],
  })
    .min(1)
    .max(255)
    .describe("Project key"),
  issueTypeId: configString({
    "x-options-resolver": JIRA_RESOLVERS.ISSUE_TYPE_OPTIONS,
    "x-depends-on": ["connectionId", "projectKey"],
  })
    .min(1)
    .max(128)
    .describe("Issue type"),
  summary: configString({ "x-editor-types": ["raw"] })
    .min(1)
    .max(255)
    .describe("Issue summary"),
  description: configString({ "x-editor-types": ["raw"] })
    .max(32_767)
    .optional()
    .describe("Issue description"),
  priorityId: configString({
    "x-options-resolver": JIRA_RESOLVERS.PRIORITY_OPTIONS,
    "x-depends-on": ["connectionId"],
  })
    .max(128)
    .optional()
    .describe("Priority"),
  /**
   * Optional additional field mappings. The operator
   * picks a Jira field from the cascading dropdown and provides a
   * template value (rendered before this action runs).
   */
  fieldMappings: z
    .array(jiraFieldMappingSchema)
    .max(100)
    .optional()
    .describe("Additional Jira field mappings"),
});

const jiraTransitionIssueConfigSchema = z.object({
  connectionId: configString({
    "x-options-resolver": JIRA_RESOLVERS.CONNECTION_OPTIONS,
  })
    .min(1)
    .max(128)
    .describe("Jira connection"),
  /**
   * Explicit issue key. When omitted, the dispatch engine resolves it
   * from the upstream `jira.issue` artifact in the current run scope.
   */
  issueKey: configString({ "x-editor-types": ["raw"] })
    .max(255)
    .optional()
    .describe("Jira issue key (defaults to upstream jira.issue)"),
  transitionId: configString({
    "x-options-resolver": JIRA_RESOLVERS.TRANSITION_OPTIONS,
    "x-depends-on": ["connectionId", "issueKey"],
  })
    .min(1)
    .max(128)
    .describe("Transition to apply"),
  comment: configString({ "x-editor-types": ["raw"] })
    .max(32_767)
    .optional()
    .describe("Optional comment posted with the transition"),
});

const jiraAddCommentConfigSchema = z.object({
  connectionId: configString({
    "x-options-resolver": JIRA_RESOLVERS.CONNECTION_OPTIONS,
  })
    .min(1)
    .max(128)
    .describe("Jira connection"),
  issueKey: configString({ "x-editor-types": ["raw"] })
    .max(255)
    .optional()
    .describe("Jira issue key (defaults to upstream jira.issue)"),
  body: configString({ "x-editor-types": ["raw"] })
    .min(1)
    .max(32_767)
    .describe("Comment body"),
});

/**
 * Read-only issue search. The operator supplies a connection plus either
 * a structured query (project / status / summary contains) and/or a raw
 * JQL string; the action ANDs them and queries Jira's search endpoint.
 */
export const jiraSearchIssuesConfigSchema = z
  .object({
    connectionId: configString({
      "x-options-resolver": JIRA_RESOLVERS.CONNECTION_OPTIONS,
    })
      .min(1)
      .max(128)
      .describe("Jira connection"),
    projectKey: configString({
      "x-options-resolver": JIRA_RESOLVERS.PROJECT_OPTIONS,
      "x-depends-on": ["connectionId"],
    })
      .max(255)
      .optional()
      .describe("Restrict to a project"),
    status: configString({ "x-editor-types": ["raw"] })
      .max(255)
      .optional()
      .describe('Match an exact status name (e.g. "Open")'),
    statusCategory: z
      .enum(["new", "indeterminate", "done"])
      .optional()
      .describe(
        "Match a status category: new = To Do, indeterminate = In Progress, done = Done",
      ),
    labels: configString({ "x-editor-types": ["raw"] })
      .max(1024)
      .optional()
      .describe(
        "Match issues carrying ALL of these labels. Space- or comma-separated; the most reliable way to find the ticket for a specific system (tag it with a stable label on create, e.g. checkstack-sys-<systemId>).",
      ),
    summaryContains: configString({ "x-editor-types": ["raw"] })
      .max(1024)
      .optional()
      .describe(
        "Match issues whose summary contains this text. Jira's text match is fuzzy/word-stemmed, so this OVER-matches unrelated tickets — prefer `labels` to correlate to a specific entity.",
      ),
    jql: configString({ "x-editor-types": ["raw"] })
      .max(8192)
      .optional()
      .describe("Raw JQL, ANDed with the structured filters above"),
  })
  .superRefine((data, ctx) => {
    const hasStructured = [
      data.projectKey,
      data.status,
      data.statusCategory,
      data.labels,
      data.summaryContains,
    ].some((v) => typeof v === "string" && v.trim().length > 0);
    const hasJql = typeof data.jql === "string" && data.jql.trim().length > 0;
    if (!hasStructured && !hasJql) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message:
          "Provide at least one filter (project, status, labels, summary, or raw JQL)",
        path: ["jql"],
      });
    }
  });

// ─── Helpers ───────────────────────────────────────────────────────────

/**
 * Resolve a Jira issue key from explicit config or fall back to the
 * most recent upstream `jira.issue` artifact in the run scope.
 */
function resolveIssueKey(
  configKey: string | undefined,
  consumed: Record<string, unknown>,
): string | undefined {
  if (configKey && configKey.trim().length > 0) return configKey;
  const jiraIssue = consumed["issue"];
  if (
    jiraIssue &&
    typeof jiraIssue === "object" &&
    "issueKey" in jiraIssue &&
    typeof (jiraIssue as { issueKey: unknown }).issueKey === "string"
  ) {
    return (jiraIssue as { issueKey: string }).issueKey;
  }
  return;
}

async function loadJiraClient(
  connectionId: string,
  connectionStore: ConnectionStore,
  logger: Logger,
) {
  const connection =
    await connectionStore.getConnectionWithCredentials(connectionId);
  if (!connection) {
    return { error: `Jira connection not found: ${connectionId}` as const };
  }
  const config = connection.config as JiraConnectionConfig;
  return { client: createJiraClientFromConfig(config, logger), config };
}

/**
 * Names of the search filters that were configured but rendered to an empty
 * string. A broadened search could match unrelated issues, so both `execute`
 * and `dryRun` refuse it.
 */
function findEmptySearchFilter(
  config: z.infer<typeof jiraSearchIssuesConfigSchema>,
): string | undefined {
  const entry = (
    [
      ["projectKey", config.projectKey],
      ["status", config.status],
      ["statusCategory", config.statusCategory],
      ["labels", config.labels],
      ["summaryContains", config.summaryContains],
      ["jql", config.jql],
    ] as const
  ).find(([, value]) => typeof value === "string" && value.trim().length === 0);
  return entry?.[0];
}

function emptySearchFilterMessage(name: string): string {
  return `Search filter "${name}" rendered to an empty value. Refusing to run a broadened search that could match unrelated issues. Check the template (e.g. the referenced trigger field may be missing).`;
}

/**
 * Dry-run connection check. Reads the REDACTED connection (no credential
 * resolution, no network): it must exist, belong to the Jira provider and carry
 * a base URL. Returns the non-secret bits the request builders need.
 */
async function loadDryRunConnection({
  connectionId,
  connectionStore,
}: {
  connectionId: string;
  connectionStore: ConnectionStore;
}): Promise<
  | { name: string; baseUrl: string; authMode: JiraAuthMode }
  | { problem: string }
> {
  const connection = await connectionStore.getConnection(connectionId);
  if (!connection) {
    return { problem: `Jira connection not found: ${connectionId}` };
  }
  if (connection.providerId !== JIRA_PROVIDER_QUALIFIED_ID) {
    return {
      problem: `Connection "${connection.name}" is not a Jira connection (provider ${connection.providerId}).`,
    };
  }
  const config = connection.configPreview as Partial<JiraConnectionConfig>;
  if (!config.baseUrl) {
    return {
      problem: `Jira connection "${connection.name}" has no base URL configured.`,
    };
  }
  return {
    name: connection.name,
    baseUrl: config.baseUrl,
    authMode: config.authMode ?? "cloud",
  };
}

/** The request as a dry run shows it: credentials never leave the store. */
function describeJiraRequest({
  plan,
}: {
  plan: JiraRequestPlan;
}): Record<string, unknown> {
  return {
    method: plan.method,
    url: plan.url,
    headers: redactHeaders({
      headers: {
        Authorization: "<connection credentials>",
        "Content-Type": "application/json",
        Accept: "application/json",
      },
    }),
    body: plan.body,
  };
}

const MISSING_ISSUE_KEY =
  "No issueKey provided and no upstream jira.issue artifact in scope";

// ─── Actions ───────────────────────────────────────────────────────────

export function createJiraActions(): ActionDefinition<unknown, unknown>[] {
  // Each action resolves the connection store lazily inside `execute`
  // via `getService(connectionStoreRef)`. Doing it at execute time
  // (rather than baking it in at registration time) lets this plugin's
  // init run without consuming `connectionStoreRef` — important because
  // integration-backend registers that service inside its own `init()`,
  // so the topological sort can't statically order this plugin's init
  // after that.
  const createIssueAction: ActionDefinition<
    z.infer<typeof jiraCreateIssueConfigSchema>,
    z.infer<typeof jiraIssueDataSchema>
  > = {
    id: "create_issue",
    displayName: "Create Jira issue",
    description: "Create a new issue in a Jira project",
    category: "Jira",
    icon: "Ticket",
    connectionProviderId: JIRA_PROVIDER_QUALIFIED_ID,
    requiredAccessRules: [
      qualifyAccessRuleId(pluginMetadata, jiraAccess.createIssue),
    ],
    config: new Versioned({
      version: 1,
      schema: jiraCreateIssueConfigSchema,
    }),
    produces: "issue",
    // No network: the live-field coercion of fieldMappings needs Jira, so the
    // mappings are listed raw and checked when the step runs for real.
    dryRun: async ({ config, getService }) => {
      const connectionStore = await getService(connectionStoreRef);
      const connection = await loadDryRunConnection({
        connectionId: config.connectionId,
        connectionStore,
      });
      if ("problem" in connection) {
        return dryRunProblems({ problems: [connection.problem] });
      }
      const plan = buildCreateIssueRequest({
        authMode: connection.authMode,
        baseUrl: connection.baseUrl,
        projectKey: config.projectKey,
        issueTypeId: config.issueTypeId,
        summary: config.summary,
        description: config.description,
        priorityId: config.priorityId,
      });
      const mappings = config.fieldMappings ?? [];
      return dryRunPlan({
        summary:
          `Would create a Jira issue "${config.summary}" in project ${config.projectKey} via connection "${connection.name}". Nothing was sent.` +
          (mappings.length > 0
            ? ` ${mappings.length} additional field mapping(s) are validated against Jira's live fields only when the step runs for real.`
            : ""),
        payload: {
          ...describeJiraRequest({ plan }),
          unresolvedFieldMappings: mappings,
        },
      });
    },
    execute: async ({ config, logger, getService }) => {
      const connectionStore = await getService(connectionStoreRef);
      const loaded = await loadJiraClient(
        config.connectionId,
        connectionStore,
        logger,
      );
      if ("error" in loaded) {
        return { success: false, error: loaded.error };
      }
      const { client, config: connConfig } = loaded;
      try {
        // Coerce + validate the operator's field mappings against the live Jira
        // field schema (the config value is always a string, but Jira fields are
        // typed). This turns e.g. labels `["x"]` into a real array and rejects an
        // unknown field key / bad option value with a clear error, instead of
        // sending a malformed payload Jira rejects with an opaque 400.
        const mappings = config.fieldMappings ?? [];
        let additionalFields: Record<string, unknown> = {};
        if (mappings.length > 0) {
          const fieldMeta = await client.getFields(
            config.projectKey,
            config.issueTypeId,
          );
          const coerced = buildAdditionalFields({
            mappings,
            fields: fieldMeta,
          });
          if (coerced.errors.length > 0) {
            return {
              success: false,
              error: `Invalid additional field(s): ${coerced.errors.join(" ")}`,
            };
          }
          additionalFields = coerced.additionalFields;
        }
        const result = await client.createIssue({
          projectKey: config.projectKey,
          issueTypeId: config.issueTypeId,
          summary: config.summary,
          description: config.description,
          priorityId: config.priorityId,
          additionalFields:
            Object.keys(additionalFields).length > 0
              ? additionalFields
              : undefined,
        });
        const issueUrl = `${connConfig.baseUrl.replace(/\/$/, "")}/browse/${result.key}`;
        logger.info(`Automation created Jira issue ${result.key}`);
        return {
          success: true,
          externalId: result.key,
          artifact: {
            issueKey: result.key,
            projectKey: config.projectKey,
            issueUrl,
            id: result.id,
          },
        };
      } catch (error) {
        const message = extractErrorMessage(error, "Unknown error");
        if (
          message.includes("429") ||
          message.toLowerCase().includes("rate limit")
        ) {
          return {
            success: false,
            error: `Rate limited by Jira: ${message}`,
            retryAfterMs: 60_000,
          };
        }
        return {
          success: false,
          error: `Failed to create Jira issue: ${message}`,
        };
      }
    },
  };

  const transitionIssueAction: ActionDefinition<
    z.infer<typeof jiraTransitionIssueConfigSchema>,
    z.infer<typeof jiraIssueDataSchema>
  > = {
    id: "transition_issue",
    displayName: "Transition Jira issue",
    description: "Apply a workflow transition to an existing Jira issue",
    category: "Jira",
    icon: "ArrowRightLeft",
    connectionProviderId: JIRA_PROVIDER_QUALIFIED_ID,
    requiredAccessRules: [
      qualifyAccessRuleId(pluginMetadata, jiraAccess.transitionIssue),
    ],
    config: new Versioned({
      version: 1,
      schema: jiraTransitionIssueConfigSchema,
    }),
    consumes: ["issue"],
    produces: "issue",
    // No network: whether the transition is available on the issue is only
    // known to Jira, so that check happens when the step runs for real.
    dryRun: async ({ config, consumedArtifacts, getService }) => {
      const problems: string[] = [];
      const issueKey = resolveIssueKey(config.issueKey, consumedArtifacts);
      if (!issueKey) problems.push(MISSING_ISSUE_KEY);
      const connectionStore = await getService(connectionStoreRef);
      const connection = await loadDryRunConnection({
        connectionId: config.connectionId,
        connectionStore,
      });
      if ("problem" in connection) problems.push(connection.problem);
      if (problems.length > 0 || !issueKey || "problem" in connection) {
        return dryRunProblems({ problems });
      }
      const plan = buildTransitionRequest({
        authMode: connection.authMode,
        baseUrl: connection.baseUrl,
        issueKey,
        transitionId: config.transitionId,
        comment: config.comment,
      });
      return dryRunPlan({
        summary: `Would apply transition ${config.transitionId} to ${issueKey} via connection "${connection.name}". Nothing was sent; whether the transition is available is checked when the step runs for real.`,
        payload: describeJiraRequest({ plan }),
      });
    },
    execute: async ({ config, consumedArtifacts, logger, getService }) => {
      const issueKey = resolveIssueKey(config.issueKey, consumedArtifacts);
      if (!issueKey) {
        return {
          success: false,
          error: MISSING_ISSUE_KEY,
        };
      }
      const connectionStore = await getService(connectionStoreRef);
      const loaded = await loadJiraClient(
        config.connectionId,
        connectionStore,
        logger,
      );
      if ("error" in loaded) {
        return { success: false, error: loaded.error };
      }
      const { client, config: connConfig } = loaded;
      try {
        const result = await client.transitionIssue(
          issueKey,
          config.transitionId,
          config.comment,
        );
        const status = await client.getIssueStatus(issueKey);
        logger.info(
          result.alreadyApplied
            ? `Issue ${issueKey} already in target status — skipped`
            : `Transitioned ${issueKey} via ${config.transitionId}`,
        );
        const issueUrl = `${connConfig.baseUrl.replace(/\/$/, "")}/browse/${issueKey}`;
        return {
          success: true,
          externalId: issueKey,
          artifact: {
            issueKey,
            projectKey: issueKey.split("-")[0] ?? "",
            issueUrl,
            id: issueKey,
            status: status?.name,
          },
        };
      } catch (error) {
        const message = extractErrorMessage(error, "Unknown error");
        return {
          success: false,
          error: `Failed to transition Jira issue: ${message}`,
        };
      }
    },
  };

  const addCommentAction: ActionDefinition<
    z.infer<typeof jiraAddCommentConfigSchema>,
    { commentId: string; issueKey: string }
  > = {
    id: "add_comment",
    displayName: "Add Jira comment",
    description: "Post a comment on an existing Jira issue",
    category: "Jira",
    icon: "MessageSquare",
    connectionProviderId: JIRA_PROVIDER_QUALIFIED_ID,
    requiredAccessRules: [
      qualifyAccessRuleId(pluginMetadata, jiraAccess.addComment),
    ],
    config: new Versioned({
      version: 1,
      schema: jiraAddCommentConfigSchema,
    }),
    consumes: ["issue"],
    dryRun: async ({ config, consumedArtifacts, getService }) => {
      const problems: string[] = [];
      const issueKey = resolveIssueKey(config.issueKey, consumedArtifacts);
      if (!issueKey) problems.push(MISSING_ISSUE_KEY);
      const connectionStore = await getService(connectionStoreRef);
      const connection = await loadDryRunConnection({
        connectionId: config.connectionId,
        connectionStore,
      });
      if ("problem" in connection) problems.push(connection.problem);
      if (problems.length > 0 || !issueKey || "problem" in connection) {
        return dryRunProblems({ problems });
      }
      const plan = buildCommentRequest({
        authMode: connection.authMode,
        baseUrl: connection.baseUrl,
        issueKey,
        body: config.body,
      });
      return dryRunPlan({
        summary: `Would post a comment on ${issueKey} via connection "${connection.name}". Nothing was sent.`,
        payload: describeJiraRequest({ plan }),
      });
    },
    execute: async ({ config, consumedArtifacts, logger, getService }) => {
      const issueKey = resolveIssueKey(config.issueKey, consumedArtifacts);
      if (!issueKey) {
        return {
          success: false,
          error: MISSING_ISSUE_KEY,
        };
      }
      const connectionStore = await getService(connectionStoreRef);
      const loaded = await loadJiraClient(
        config.connectionId,
        connectionStore,
        logger,
      );
      if ("error" in loaded) {
        return { success: false, error: loaded.error };
      }
      const { client } = loaded;
      try {
        const result = await client.addComment(issueKey, config.body);
        logger.info(`Posted Jira comment ${result.id} on ${issueKey}`);
        return {
          success: true,
          externalId: result.id,
          artifact: { commentId: result.id, issueKey },
        };
      } catch (error) {
        const message = extractErrorMessage(error, "Unknown error");
        return {
          success: false,
          error: `Failed to add Jira comment: ${message}`,
        };
      }
    },
  };

  const searchIssuesAction: ActionDefinition<
    z.infer<typeof jiraSearchIssuesConfigSchema>,
    z.infer<typeof jiraIssueSearchDataSchema>
  > = {
    id: "search_issues",
    displayName: "Search Jira issues",
    description:
      "Read-only lookup for matching Jira issues (e.g. check for an existing open ticket before creating one)",
    category: "Jira",
    icon: "Search",
    connectionProviderId: JIRA_PROVIDER_QUALIFIED_ID,
    requiredAccessRules: [
      qualifyAccessRuleId(pluginMetadata, jiraAccess.searchIssues),
    ],
    config: new Versioned({
      version: 1,
      schema: jiraSearchIssuesConfigSchema,
    }),
    produces: "issue_search",
    // Searching is read-only but still a call to Jira, which a dry run never
    // makes: it shows the JQL and request instead of the matches.
    dryRun: async ({ config, getService }) => {
      const problems: string[] = [];
      const emptyFilter = findEmptySearchFilter(config);
      if (emptyFilter) problems.push(emptySearchFilterMessage(emptyFilter));
      const connectionStore = await getService(connectionStoreRef);
      const connection = await loadDryRunConnection({
        connectionId: config.connectionId,
        connectionStore,
      });
      if ("problem" in connection) problems.push(connection.problem);
      if (problems.length > 0 || "problem" in connection) {
        return dryRunProblems({ problems });
      }
      const jql = buildSearchJql({
        jql: config.jql,
        projectKey: config.projectKey,
        status: config.status,
        statusCategory: config.statusCategory,
        labels: config.labels,
        summaryContains: config.summaryContains,
      });
      const plan = buildSearchRequest({
        authMode: connection.authMode,
        baseUrl: connection.baseUrl,
        jql,
        maxResults: DEFAULT_SEARCH_MAX_RESULTS,
      });
      return dryRunPlan({
        summary: `Would search Jira with JQL: ${jql}. Nothing was sent, so no matches are shown.`,
        payload: { jql, ...describeJiraRequest({ plan }) },
      });
    },
    execute: async ({ config, logger, getService }) => {
      const connectionStore = await getService(connectionStoreRef);
      const loaded = await loadJiraClient(
        config.connectionId,
        connectionStore,
        logger,
      );
      if ("error" in loaded) {
        return { success: false, error: loaded.error };
      }
      const { client } = loaded;
      // Empty-filter guard: a filter the operator CONFIGURED but whose template
      // rendered to an empty string (e.g. `{{ trigger.payload.systemName }}`
      // when `systemName` is absent) would otherwise be silently dropped,
      // collapsing the search to "every ticket in the project" and acting on an
      // arbitrary unrelated issue. Fail loudly instead of broadening the search.
      const emptyFilter = findEmptySearchFilter(config);
      if (emptyFilter) {
        return { success: false, error: emptySearchFilterMessage(emptyFilter) };
      }
      try {
        const result = await client.searchIssues({
          jql: config.jql,
          projectKey: config.projectKey,
          status: config.status,
          statusCategory: config.statusCategory,
          labels: config.labels,
          summaryContains: config.summaryContains,
        });
        logger.info(
          `Jira search matched ${result.count} issue(s)` +
            (result.firstIssueKey ? ` (first: ${result.firstIssueKey})` : ""),
        );
        return {
          success: true,
          artifact: {
            found: result.found,
            count: result.count,
            issues: result.issues,
            firstIssueKey: result.firstIssueKey,
          },
        };
      } catch (error) {
        const message = extractErrorMessage(error, "Unknown error");
        if (
          message.includes("429") ||
          message.toLowerCase().includes("rate limit")
        ) {
          return {
            success: false,
            error: `Rate limited by Jira: ${message}`,
            retryAfterMs: 60_000,
          };
        }
        return {
          success: false,
          error: `Failed to search Jira issues: ${message}`,
        };
      }
    },
  };

  return [
    createIssueAction as ActionDefinition<unknown, unknown>,
    transitionIssueAction as ActionDefinition<unknown, unknown>,
    addCommentAction as ActionDefinition<unknown, unknown>,
    searchIssuesAction as ActionDefinition<unknown, unknown>,
  ];
}
