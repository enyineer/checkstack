/**
 * Pure builders for the Jira REST requests the automation actions send.
 *
 * The client (`jira-client.ts`) sends exactly what these return, and the
 * actions' `dryRun` reports exactly what these return, so a dry-run payload can
 * never drift from the real request. No I/O happens here.
 */
import type { JiraAuthMode } from "./provider";

export const JIRA_API_VERSIONS = {
  cloud: { api: "3" },
  datacenter: { api: "2" },
} as const;

export interface JiraRequestPlan {
  method: "POST";
  url: string;
  body: Record<string, unknown>;
}

/** Cloud (API v3) wants Atlassian Document Format; Data Center takes plain text. */
export function buildRichText({
  authMode,
  text,
}: {
  authMode: JiraAuthMode;
  text: string;
}): string | Record<string, unknown> {
  return authMode === "datacenter"
    ? text
    : {
        type: "doc",
        version: 1,
        content: [{ type: "paragraph", content: [{ type: "text", text }] }],
      };
}

export function jiraApiUrl({
  authMode,
  baseUrl,
  path,
}: {
  authMode: JiraAuthMode;
  baseUrl: string;
  path: string;
}): string {
  return `${baseUrl.replace(/\/$/, "")}/rest/api/${JIRA_API_VERSIONS[authMode].api}${path}`;
}

export function buildCreateIssueRequest({
  authMode,
  baseUrl,
  projectKey,
  issueTypeId,
  summary,
  description,
  priorityId,
  additionalFields,
}: {
  authMode: JiraAuthMode;
  baseUrl: string;
  projectKey: string;
  issueTypeId: string;
  summary: string;
  description?: string;
  priorityId?: string;
  additionalFields?: Record<string, unknown>;
}): JiraRequestPlan {
  const fields: Record<string, unknown> = {
    project: { key: projectKey },
    issuetype: { id: issueTypeId },
    summary,
    ...additionalFields,
  };
  if (description) {
    fields.description = buildRichText({ authMode, text: description });
  }
  if (priorityId) {
    fields.priority = { id: priorityId };
  }
  return {
    method: "POST",
    url: jiraApiUrl({ authMode, baseUrl, path: "/issue" }),
    body: { fields },
  };
}

export function buildTransitionRequest({
  authMode,
  baseUrl,
  issueKey,
  transitionId,
  comment,
}: {
  authMode: JiraAuthMode;
  baseUrl: string;
  issueKey: string;
  transitionId: string;
  comment?: string;
}): JiraRequestPlan {
  const body: Record<string, unknown> = { transition: { id: transitionId } };
  if (comment) {
    body.update = {
      comment: [{ add: { body: buildRichText({ authMode, text: comment }) } }],
    };
  }
  return {
    method: "POST",
    url: jiraApiUrl({
      authMode,
      baseUrl,
      path: `/issue/${encodeURIComponent(issueKey)}/transitions`,
    }),
    body,
  };
}

export function buildCommentRequest({
  authMode,
  baseUrl,
  issueKey,
  body,
}: {
  authMode: JiraAuthMode;
  baseUrl: string;
  issueKey: string;
  body: string;
}): JiraRequestPlan {
  return {
    method: "POST",
    url: jiraApiUrl({
      authMode,
      baseUrl,
      path: `/issue/${encodeURIComponent(issueKey)}/comment`,
    }),
    body: { body: buildRichText({ authMode, text: body }) },
  };
}

export function buildSearchRequest({
  authMode,
  baseUrl,
  jql,
  maxResults,
}: {
  authMode: JiraAuthMode;
  baseUrl: string;
  jql: string;
  maxResults: number;
}): JiraRequestPlan {
  // Cloud removed the legacy `/search` (HTTP 410); Data Center only has it.
  const path = authMode === "datacenter" ? "/search" : "/search/jql";
  return {
    method: "POST",
    url: jiraApiUrl({ authMode, baseUrl, path }),
    body: { jql, maxResults, fields: ["summary", "status"] },
  };
}
