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
  createIssue: defineAccessRule({ plugin: pluginMetadata, resource: "create_issue", label: "Jira issue creation", labelPlural: "Jira issue creation", level: "manage", description: "Create Jira issues from an automation" }),
  searchIssues: defineAccessRule({ plugin: pluginMetadata, resource: "search_issues", label: "Jira issue search", labelPlural: "Jira issue search", level: "read", description: "Search Jira issues from an automation" }),
  transitionIssue: defineAccessRule({ plugin: pluginMetadata, resource: "transition_issue", label: "Jira issue transition", labelPlural: "Jira issue transitions", level: "manage", description: "Transition Jira issues from an automation" }),
  addComment: defineAccessRule({ plugin: pluginMetadata, resource: "add_comment", label: "Jira comment", labelPlural: "Jira comments", level: "manage", description: "Comment on Jira issues from an automation" }),
};
