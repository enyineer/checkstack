import {
  withBoundedBody,
  boundedFetch,
} from "@checkstack/backend-api";
import type { Logger } from "@checkstack/common";
import type {
  JiraProject,
  JiraIssueType,
  JiraField,
} from "@checkstack/integration-jira-common";
import type { JiraAuthMode } from "./provider";
import {
  buildCommentRequest,
  buildCreateIssueRequest,
  buildSearchRequest,
  buildTransitionRequest,
} from "./jira-requests";
import {
  countLabel,
  extractErrorMessage,
  type ConnectionTestOutcome,
} from "@checkstack/common";

/**
 * Per-request timeout for every call to the Jira REST API. Without it an
 * unreachable or hung Jira instance leaves the underlying `fetch` pending
 * indefinitely, which can wedge a whole automation step or AI chat turn (the
 * propose-time option resolver awaits this client). Matches the 10s budget the
 * Teams/Webex actions already use.
 */
const JIRA_REQUEST_TIMEOUT_MS = 10_000;
/** A bulk fetch of 100 issues is the largest answer Checkstack asks for. */
const MAX_JIRA_RESPONSE_BYTES = 20 * 1024 * 1024;

/**
 * Issue fields requested by the issue-lifecycle poller. Kept minimal: exactly
 * what the snapshot diff and the trigger payload need.
 */
export const ISSUE_SYNC_FIELDS = [
  "summary",
  "status",
  "labels",
  "components",
  "issuetype",
  "priority",
  "assignee",
  "created",
  "updated",
] as const;

/**
 * Connection config for generic connection management.
 * Mirrors the structure from provider.ts.
 */
export interface JiraConnectionConfig {
  authMode?: JiraAuthMode;
  baseUrl: string;
  email?: string;
  apiToken: string;
}

/**
 * Response from creating a Jira issue.
 */
export interface CreateIssueResult {
  /** Issue ID */
  id: string;
  /** Issue key (e.g., "PROJ-123") */
  key: string;
  /** Self URL */
  self: string;
}

/**
 * Priority from Jira API.
 */
export interface JiraPriority {
  id: string;
  name: string;
  iconUrl?: string;
}

/**
 * Issue creation payload.
 */
export interface CreateIssuePayload {
  projectKey: string;
  issueTypeId: string;
  summary: string;
  description?: string;
  priorityId?: string;
  additionalFields?: Record<string, unknown>;
}

/**
 * A workflow transition the current user can apply to a Jira issue.
 *
 * Returned by `getTransitions`; the `id` is what you pass back to
 * `transitionIssue`. `to` describes the destination status so callers
 * can detect "already there" idempotency.
 */
export interface JiraTransition {
  id: string;
  name: string;
  to?: {
    id: string;
    name: string;
  };
}

/**
 * Current status of an issue, as returned by `getIssueStatus`.
 */
export interface JiraIssueStatus {
  id: string;
  name: string;
  /** Top-level category (e.g. "done", "indeterminate", "new"). */
  statusCategoryKey?: string;
}

/**
 * Lightweight projection of an issue returned by `searchIssues`. Mirrors
 * the fields the `integration-jira.issue_search` artifact surfaces so an
 * automation can gate on an existing ticket without a hand-rolled fetch.
 */
export interface JiraSearchHit {
  key: string;
  url: string;
  status?: string;
  summary?: string;
}

/**
 * Result of a read-only issue search.
 */
export interface JiraSearchResult {
  found: boolean;
  count: number;
  issues: JiraSearchHit[];
  firstIssueKey?: string;
}

/**
 * Input for `searchIssues`. Either pass a raw `jql` string, or a
 * structured query that is compiled into JQL, or both (they are ANDed).
 */
export interface SearchIssuesPayload {
  jql?: string;
  projectKey?: string;
  status?: string;
  statusCategory?: string;
  /**
   * Match issues carrying ALL of these labels (`labels in (...)`). Accepts a
   * space- or comma-separated list. The reliable way to correlate to a specific
   * entity (tag the issue with a stable label on create).
   */
  labels?: string;
  summaryContains?: string;
  /** Cap on returned issues; defaults to 25, hard-capped at 100. */
  maxResults?: number;
}

/** Split a space-/comma-separated label list into individual, trimmed labels. */
function parseLabels(raw: string): string[] {
  return raw
    .split(/[\s,]+/)
    .map((label) => label.trim())
    .filter((label) => label.length > 0);
}

/**
 * Escape a value for safe inclusion inside a quoted JQL string literal.
 * JQL uses backslash escaping inside double quotes.
 */
function quoteJqlValue(value: string): string {
  return `"${value.replaceAll("\\", String.raw`\\`).replaceAll('"', String.raw`\"`)}"`;
}

/** Result cap the search action uses when none is given. */
export const DEFAULT_SEARCH_MAX_RESULTS = 25;

/** Fields asked for per create-meta page; Jira may answer with fewer. */
const CREATE_META_PAGE_SIZE = 200;
/** Stop reading create-meta pages after this many. */
const CREATE_META_MAX_PAGES = 50;

/**
 * Split raw JQL into its condition and its `ORDER BY` clause. JQL allows the
 * clause only at the very end of a query, so it must not end up inside the
 * parentheses around the condition. The words inside a quoted value are text.
 */
function splitOrderBy(jql: string): { condition: string; orderBy: string | undefined } {
  const quotedOrClause = /"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\border\s+by\b/gi;
  for (const match of jql.matchAll(quotedOrClause)) {
    if (/^["']/.test(match[0])) continue;
    return {
      condition: jql.slice(0, match.index).trim(),
      orderBy: jql.slice(match.index).trim(),
    };
  }
  return { condition: jql.trim(), orderBy: undefined };
}

/**
 * Compile a structured query (plus optional raw JQL) into a single JQL
 * string. Clauses are ANDed; an empty query yields an empty string.
 */
export function buildSearchJql(payload: SearchIssuesPayload): string {
  const { jql, projectKey, status, statusCategory, labels, summaryContains } =
    payload;
  const clauses: string[] = [];
  if (projectKey && projectKey.trim().length > 0) {
    clauses.push(`project = ${quoteJqlValue(projectKey.trim())}`);
  }
  if (status && status.trim().length > 0) {
    clauses.push(`status = ${quoteJqlValue(status.trim())}`);
  }
  if (statusCategory && statusCategory.trim().length > 0) {
    clauses.push(`statusCategory = ${quoteJqlValue(statusCategory.trim())}`);
  }
  if (labels && labels.trim().length > 0) {
    // Require ALL labels (AND of equality clauses) so multi-label correlation
    // narrows rather than broadens.
    for (const label of parseLabels(labels)) {
      clauses.push(`labels = ${quoteJqlValue(label)}`);
    }
  }
  if (summaryContains && summaryContains.trim().length > 0) {
    clauses.push(`summary ~ ${quoteJqlValue(summaryContains.trim())}`);
  }
  const { condition, orderBy } = splitOrderBy(jql ?? "");
  if (condition.length > 0) clauses.push(`(${condition})`);
  const compiled = clauses.join(" AND ");
  if (compiled.length === 0) return orderBy ?? "";
  // Deterministic ordering so `firstIssueKey` is stable across runs (the
  // recovery flow comments on / transitions the first match). The operator's
  // own ORDER BY wins: JQL allows only one.
  return `${compiled} ${orderBy ?? "ORDER BY created DESC"}`;
}

/**
 * Options for creating a Jira client.
 */
interface JiraClientOptions {
  authMode?: JiraAuthMode;
  baseUrl: string;
  email?: string;
  apiToken: string;
  logger: Logger;
}

/**
 * API version per api-name.
 * Data Center versions each api-name independently.
 * Currently we only use the 'api' name. Cloud=3, Data Center=2.
 */
const API_VERSIONS = {
  cloud: { api: "3", agile: "1", auth: "1" },
  datacenter: { api: "2", agile: "1", auth: "1" },
} as const;

/**
 * Create a typed Jira REST API client.
 */
export function createJiraClient(options: JiraClientOptions) {
  const { baseUrl, email, apiToken, logger, authMode = "cloud" } = options;

  // Build auth header based on mode
  const authHeader =
    authMode === "datacenter"
      ? `Bearer ${apiToken}`
      : `Basic ${Buffer.from(`${email}:${apiToken}`).toString("base64")}`;

  // Resolve API version for the 'api' name
  const apiVersion = API_VERSIONS[authMode].api;

  /**
   * Make an authenticated request to the Jira API.
   */
  async function request<T>(path: string, init?: RequestInit): Promise<T> {
    const url = `${baseUrl.replace(/\/$/, "")}/rest/api/${apiVersion}${path}`;

    const answer = await boundedFetch(url, {
      ...init,
      headers: {
        Authorization: authHeader,
        "Content-Type": "application/json",
        Accept: "application/json",
        ...init?.headers,
      },
      signal: init?.signal ?? AbortSignal.timeout(JIRA_REQUEST_TIMEOUT_MS),
    });
    const response = withBoundedBody({
      response: answer,
      maxBytes: MAX_JIRA_RESPONSE_BYTES,
    });

    if (!response.ok) {
      const errorText = await response.text();
      logger.error(
        `Jira API error: ${response.status} ${response.statusText}`,
        { url, error: errorText },
      );
      throw new Error(`Jira API error: ${response.status} - ${errorText}`);
    }

    return response.json() as Promise<T>;
  }

  return {
    /**
     * Test connection by fetching the current user.
     */
    async testConnection(): Promise<ConnectionTestOutcome> {
      try {
        // Cloud returns accountId, Data Center returns name/key — we only check for success
        await request<Record<string, unknown>>("/myself");
        return { ok: true, message: "Connected to Jira." };
      } catch (error) {
        return {
          ok: false,
          message: extractErrorMessage(error, "Unknown error"),
        };
      }
    },

    /**
     * Get all accessible projects.
     */
    async getProjects(): Promise<JiraProject[]> {
      interface ProjectResponse {
        id: string;
        key: string;
        name: string;
        avatarUrls?: Record<string, string>;
      }

      const result = await request<ProjectResponse[]>("/project");
      return result.map((p) => ({
        id: p.id,
        key: p.key,
        name: p.name,
        avatarUrls: p.avatarUrls,
      }));
    },

    /**
     * Get the components defined on a project (same endpoint on Cloud v3
     * and Data Center v2).
     */
    async getComponents(
      projectKey: string,
    ): Promise<Array<{ id: string; name: string }>> {
      const result = await request<Array<{ id: string; name: string }>>(
        `/project/${encodeURIComponent(projectKey)}/components`,
      );
      return result.map((c) => ({ id: c.id, name: c.name }));
    },

    /**
     * Get issue types for a project.
     * Uses the /project/{projectIdOrKey}?expand=issueTypes endpoint.
     */
    async getIssueTypes(projectKey: string): Promise<JiraIssueType[]> {
      interface ProjectWithIssueTypes {
        id: string;
        key: string;
        name: string;
        issueTypes: Array<{
          id: string;
          name: string;
          description?: string;
          iconUrl?: string;
          subtask: boolean;
        }>;
      }

      logger.debug(`Fetching issue types for project: ${projectKey}`);

      const result = await request<ProjectWithIssueTypes>(
        `/project/${encodeURIComponent(projectKey)}?expand=issueTypes`,
      );

      logger.debug(
        `Found ${
          result.issueTypes?.length ?? 0
        } issue types for project ${projectKey}`,
      );

      // Filter out subtasks for simpler UX
      return (result.issueTypes || [])
        .filter((t) => !t.subtask)
        .map((t) => ({
          id: t.id,
          name: t.name,
          description: t.description,
          iconUrl: t.iconUrl,
          subtask: t.subtask,
        }));
    },

    /**
     * Get fields available for creating issues with a specific type.
     *
     * Uses the granular per-issue-type createmeta endpoint
     * `/issue/createmeta/{projectIdOrKey}/issuetypes/{issueTypeId}` — the
     * replacement for the bulk `/issue/createmeta` that Jira REMOVED in 9.0
     * (it 404s on modern Server/Data Center). The granular endpoint exists on
     * Cloud and on Server/DC >= 8.4.
     *
     * The field array key DIFFERS by deployment, which is why reading only one
     * left the field-mapping dropdown empty ("No options available"):
     *   - Jira Cloud (`PageOfCreateMetaIssueTypeWithField`) returns it under
     *     `fields`.
     *   - Jira Server / Data Center returns it under the standard paginated
     *     `values` key (verified on 9.12).
     * We accept either. Each entry carries the field id under `fieldId` (Cloud
     * may also send `key`); DC entries have no `key`.
     *
     * The endpoint is paginated (50 fields by default), so every page is read:
     * issue creation rejects a mapped field that is missing from this list.
     */
    async getFields(
      projectKey: string,
      issueTypeId: string,
    ): Promise<JiraField[]> {
      interface FieldMeta {
        key?: string;
        fieldId?: string;
        name: string;
        required: boolean;
        schema?: {
          type: string;
          items?: string;
          system?: string;
          custom?: string;
          customId?: number;
        };
        allowedValues?: Array<{ id: string; name?: string; value?: string }>;
      }
      // Paginated bean: Cloud puts the field list under `fields`, Server/DC
      // under `values`.
      interface CreateMetaFields {
        startAt?: number;
        maxResults?: number;
        total?: number;
        isLast?: boolean;
        fields?: FieldMeta[];
        values?: FieldMeta[];
      }

      logger.debug(
        `Fetching fields for project: ${projectKey}, issueType: ${issueTypeId}`,
      );

      const fieldList: FieldMeta[] = [];
      for (let page = 0; page < CREATE_META_MAX_PAGES; page++) {
        const result = await request<CreateMetaFields>(
          `/issue/createmeta/${encodeURIComponent(
            projectKey,
          )}/issuetypes/${encodeURIComponent(
            issueTypeId,
          )}?startAt=${fieldList.length}&maxResults=${CREATE_META_PAGE_SIZE}`,
        );

        const pageFields = result.fields ?? result.values;
        // Neither field-list key present => an unexpected response shape (a Jira
        // version that changed the contract, or an error body). Surface it loudly
        // instead of leaving an operator guessing at a missing field.
        if (pageFields === undefined) {
          logger.warn(
            `Jira createmeta response for project "${projectKey}", issueType "${issueTypeId}" had neither a "fields" nor "values" array (response keys: ${
              Object.keys(result).join(", ") || "none"
            }). The field-mapping dropdown will be incomplete.`,
          );
          break;
        }
        fieldList.push(...pageFields);
        const isLast =
          result.isLast ??
          (result.total === undefined || fieldList.length >= result.total);
        if (isLast || pageFields.length === 0) break;
      }

      logger.debug(
        `Found ${countLabel({ count: fieldList.length, singular: "field" })} for project ${projectKey}, issueType ${issueTypeId}`,
      );

      return fieldList.map((meta) => ({
        // DC entries carry only `fieldId`; Cloud may also send `key`.
        key: meta.key || meta.fieldId || "",
        name: meta.name,
        required: meta.required,
        schema: meta.schema,
        allowedValues: meta.allowedValues,
      }));
    },

    /**
     * Get available priorities.
     */
    async getPriorities(): Promise<JiraPriority[]> {
      interface PriorityResponse {
        id: string;
        name: string;
        iconUrl?: string;
      }

      const result = await request<PriorityResponse[]>("/priority");
      return result.map((p) => ({
        id: p.id,
        name: p.name,
        iconUrl: p.iconUrl,
      }));
    },

    /**
     * Create a new issue.
     */
    async createIssue(payload: CreateIssuePayload): Promise<CreateIssueResult> {
      const {
        projectKey,
        issueTypeId,
        summary,
        description,
        priorityId,
        additionalFields,
      } = payload;

      const plan = buildCreateIssueRequest({
        authMode,
        baseUrl,
        projectKey,
        issueTypeId,
        summary,
        description,
        priorityId,
        additionalFields,
      });

      return request<CreateIssueResult>("/issue", {
        method: plan.method,
        body: JSON.stringify(plan.body),
      });
    },

    /**
     * Get the current status of an issue. Used by `transitionIssue` to
     * short-circuit when the destination already matches.
     */
    async getIssueStatus(
      issueKey: string,
    ): Promise<JiraIssueStatus | undefined> {
      interface IssueResponse {
        fields?: {
          status?: {
            id: string;
            name: string;
            statusCategory?: { key: string };
          };
        };
      }
      const result = await request<IssueResponse>(
        `/issue/${encodeURIComponent(issueKey)}?fields=status`,
      );
      const status = result.fields?.status;
      if (!status) return;
      return {
        id: status.id,
        name: status.name,
        statusCategoryKey: status.statusCategory?.key,
      };
    },

    /**
     * Read-only issue search. Compiles the structured query (and/or raw
     * JQL) into JQL and queries the Jira search endpoint, returning a
     * lightweight projection an automation can gate on (e.g. "is there an
     * open ticket already?").
     */
    async searchIssues(
      payload: SearchIssuesPayload,
    ): Promise<JiraSearchResult> {
      const jql = buildSearchJql(payload);
      const maxResults = Math.min(
        Math.max(payload.maxResults ?? DEFAULT_SEARCH_MAX_RESULTS, 1),
        100,
      );

      interface SearchResponse {
        total?: number;
        issues?: Array<{
          key: string;
          fields?: {
            summary?: string;
            status?: { name?: string };
          };
        }>;
      }

      // Jira Cloud DEPRECATED the legacy `/search` endpoint on 2024-05-01 and
      // REMOVED it on 2025-05-01 (Atlassian CHANGE-2046); it now returns HTTP 410
      // and requires `/search/jql`. The new endpoint is paginated via
      // `nextPageToken` and returns NO `total`. Jira Data Center / Server (on-prem,
      // which can be older) still serves the legacy `/search` and has no
      // `/search/jql`, so choose the endpoint by auth mode.
      const searchPath = authMode === "datacenter" ? "/search" : "/search/jql";
      const plan = buildSearchRequest({ authMode, baseUrl, jql, maxResults });
      const result = await request<SearchResponse>(searchPath, {
        method: plan.method,
        body: JSON.stringify(plan.body),
      });

      const browseBase = baseUrl.replace(/\/$/, "");
      const issues: JiraSearchHit[] = (result.issues ?? []).map((issue) => ({
        key: issue.key,
        url: `${browseBase}/browse/${issue.key}`,
        status: issue.fields?.status?.name,
        summary: issue.fields?.summary,
      }));
      // `/search/jql` (Cloud) returns no `total`, so existence is derived from the
      // returned issues; Data Center's `/search` still provides `total`.
      const count = result.total ?? issues.length;
      return {
        found: count > 0,
        count,
        issues,
        firstIssueKey: issues[0]?.key,
      };
    },

    /**
     * One page of a lifecycle-sync search: returns the raw issue objects
     * (with the fields the issue-lifecycle diff needs) plus the cursor for
     * the next page. Cloud's `/search/jql` paginates with `nextPageToken`;
     * Data Center's legacy `/search` paginates with `startAt` / `total`. The
     * returned `next` is opaque to the caller - pass it back verbatim.
     */
    async searchIssuesPage(args: {
      jql: string;
      next?: string;
      pageSize?: number;
    }): Promise<{ issues: unknown[]; next?: string }> {
      const pageSize = Math.min(Math.max(args.pageSize ?? 100, 1), 100);
      const fields = [...ISSUE_SYNC_FIELDS];

      interface PageResponse {
        issues?: unknown[];
        nextPageToken?: string;
        isLast?: boolean;
        startAt?: number;
        total?: number;
      }

      if (authMode === "datacenter") {
        const startAt = args.next ? Number.parseInt(args.next, 10) || 0 : 0;
        const result = await request<PageResponse>("/search", {
          method: "POST",
          body: JSON.stringify({
            jql: args.jql,
            startAt,
            maxResults: pageSize,
            fields,
          }),
        });
        const issues = result.issues ?? [];
        const nextStart = startAt + issues.length;
        const hasMore =
          issues.length > 0 &&
          (result.total === undefined
            ? issues.length === pageSize
            : nextStart < result.total);
        return { issues, next: hasMore ? String(nextStart) : undefined };
      }

      const result = await request<PageResponse>("/search/jql", {
        method: "POST",
        body: JSON.stringify({
          jql: args.jql,
          maxResults: pageSize,
          fields,
          ...(args.next ? { nextPageToken: args.next } : {}),
        }),
      });
      const issues = result.issues ?? [];
      const next =
        result.isLast === false ||
        (result.isLast === undefined && result.nextPageToken)
          ? result.nextPageToken
          : undefined;
      return { issues, next };
    },

    /**
     * Fetch issues by their numeric ids (at most 100 per call), with the
     * lifecycle sync fields. Issues that no longer exist - or that the
     * connection's account can no longer see - are simply absent from the
     * result; the caller derives "missing" by comparing ids.
     *
     * Cloud: `POST /issue/bulkfetch` (missing ids are reported as
     * `issueErrors`, not as a failure). Data Center has no bulk fetch, so it
     * uses `/search` with `id in (...)` and `validateQuery: "warn"`, which
     * turns "issue does not exist" into a warning instead of a 400.
     */
    async getIssuesByIds(
      ids: ReadonlyArray<string>,
    ): Promise<{ issues: unknown[] }> {
      // Ids come from our own snapshot table, but they are interpolated
      // into JQL below - accept numeric ids only.
      const numeric = ids.filter((id) => /^\d+$/.test(id)).slice(0, 100);
      if (numeric.length === 0) return { issues: [] };
      const fields = [...ISSUE_SYNC_FIELDS];

      if (authMode === "datacenter") {
        const result = await request<{ issues?: unknown[] }>("/search", {
          method: "POST",
          body: JSON.stringify({
            jql: `id in (${numeric.join(",")})`,
            maxResults: numeric.length,
            fields,
            validateQuery: "warn",
          }),
        });
        return { issues: result.issues ?? [] };
      }

      const result = await request<{ issues?: unknown[] }>("/issue/bulkfetch", {
        method: "POST",
        body: JSON.stringify({ issueIdsOrKeys: numeric, fields }),
      });
      return { issues: result.issues ?? [] };
    },

    /**
     * Get the workflow transitions currently available on an issue.
     */
    async getTransitions(issueKey: string): Promise<JiraTransition[]> {
      interface TransitionsResponse {
        transitions: Array<{
          id: string;
          name: string;
          to?: { id: string; name: string };
        }>;
      }
      const result = await request<TransitionsResponse>(
        `/issue/${encodeURIComponent(issueKey)}/transitions`,
      );
      return (result.transitions ?? []).map((t) => ({
        id: t.id,
        name: t.name,
        to: t.to ? { id: t.to.id, name: t.to.name } : undefined,
      }));
    },

    /**
     * Apply a workflow transition to an issue. The optional `comment`
     * is posted as the transition's accompanying audit note.
     *
     * Returns `alreadyApplied: true` if the issue's current status
     * already matches the requested transition's destination, or
     * `targetStatus` — callers should treat that as success.
     */
    async transitionIssue(
      issueKey: string,
      transitionId: string,
      comment?: string,
      targetStatus?: string,
    ): Promise<{ alreadyApplied: boolean }> {
      // Check destination first so we can short-circuit idempotently.
      const [available, current] = await Promise.all([
        this.getTransitions(issueKey),
        this.getIssueStatus(issueKey),
      ]);
      const wanted = targetStatus?.trim().toLowerCase();
      if (wanted && current?.name.toLowerCase() === wanted) {
        return { alreadyApplied: true };
      }
      const target = available.find((t) => t.id === transitionId);
      if (!target) {
        const status = current ? ` The issue is in "${current.name}".` : "";
        const hint = wanted
          ? ""
          : " Set the target status on this step to count an issue that is already there as done.";
        throw new Error(
          `Transition ${transitionId} is not available on ${issueKey}.${status}${hint}`,
        );
      }
      if (target.to && current && target.to.id === current.id) {
        return { alreadyApplied: true };
      }

      const plan = buildTransitionRequest({
        authMode,
        baseUrl,
        issueKey,
        transitionId,
        comment,
      });
      // Jira returns 204 No Content for transitions — bypass `request`
      // which always tries to JSON-parse the body.
      const url = plan.url;
      const answer = await boundedFetch(url, {
        method: plan.method,
        body: JSON.stringify(plan.body),
        headers: {
          Authorization: authHeader,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        signal: AbortSignal.timeout(JIRA_REQUEST_TIMEOUT_MS),
      });
      const response = withBoundedBody({
        response: answer,
        maxBytes: MAX_JIRA_RESPONSE_BYTES,
      });
      if (!response.ok) {
        const errorText = await response.text();
        logger.error(
          `Jira API error: ${response.status} ${response.statusText}`,
          { url, error: errorText },
        );
        throw new Error(`Jira API error: ${response.status} - ${errorText}`);
      }
      return { alreadyApplied: false };
    },

    /**
     * Post a comment on an issue without a workflow transition.
     */
    async addComment(issueKey: string, body: string): Promise<{ id: string }> {
      const plan = buildCommentRequest({ authMode, baseUrl, issueKey, body });
      interface CommentResponse {
        id: string;
      }
      const result = await request<CommentResponse>(
        `/issue/${encodeURIComponent(issueKey)}/comment`,
        {
          method: plan.method,
          body: JSON.stringify(plan.body),
        },
      );
      return { id: result.id };
    },
  };
}

/**
 * Create a Jira client from a generic connection config.
 * Used with the generic connection management system.
 */
export function createJiraClientFromConfig(
  config: JiraConnectionConfig,
  logger: Logger,
) {
  return createJiraClient({
    authMode: config.authMode ?? "cloud",
    baseUrl: config.baseUrl,
    email: config.email,
    apiToken: config.apiToken,
    logger,
  });
}
