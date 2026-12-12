import { defineAccessRule } from "@checkstack/common";

import { pluginMetadata } from "./plugin-metadata";

/**
 * Per-action access rules for the Jira automation actions.
 *
 * An automation's `runAs` service account must hold the matching rule for the
 * dispatch engine to run that action - so creating Jira tickets (etc.) requires
 * a permission an admin grants to the service account's role, rather than being
 * implied by merely being able to author automations. Read-only `search_issues`
 * is a `read` rule; the mutating actions are `manage`.
 */
export const jiraAccess = {
  createIssue: defineAccessRule(pluginMetadata, { resource: "create_issue", level: "manage", description: "Create Jira issues from an automation" }),
  searchIssues: defineAccessRule(pluginMetadata, { resource: "search_issues", level: "read", description: "Search Jira issues from an automation" }),
  transitionIssue: defineAccessRule(pluginMetadata, { resource: "transition_issue", level: "manage", description: "Transition Jira issues from an automation" }),
  addComment: defineAccessRule(pluginMetadata, { resource: "add_comment", level: "manage", description: "Comment on Jira issues from an automation" }),
};
