import { defineCapabilities } from "@checkstack/common";

import { jiraAccess } from "./access";
import { pluginMetadata } from "./plugin-metadata";

/**
 * Capabilities of the Jira integration. The rules are per-action on purpose (an
 * admin may let a service account search but not create), so they stay as is;
 * the capabilities group them by what they do to Jira. A role that needs only
 * one of the three write actions keeps that rule as an advanced raw rule.
 */
export const jiraCapabilities = defineCapabilities({
  plugin: pluginMetadata,
  capabilities: {
    searchIssues: {
      title: "Search Jira from automations",
      description:
        "Let automations running as this role search Jira issues, without changing anything in Jira.",
      level: "view",
      rules: [jiraAccess.searchIssues],
    },
    writeIssues: {
      title: "Create and update Jira issues from automations",
      description:
        "Let automations running as this role create Jira issues, move them to another status and comment on them.",
      level: "edit",
      rules: [
        jiraAccess.createIssue,
        jiraAccess.transitionIssue,
        jiraAccess.addComment,
      ],
      requires: ["searchIssues"],
    },
  },
});
