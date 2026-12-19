import React from "react";
import { readyData, usePluginClient } from "@checkstack/frontend-api";
import { AutomationApi } from "@checkstack/automation-common";

/**
 * Display names for trigger event ids and action ids, for the runs pages
 * ("Jira issue lifecycle" instead of `integration-jira.issue_lifecycle`).
 * Falls back to the raw id while loading, when the lists cannot be read, or
 * for an uninstalled plugin (a label enhancement, never an empty state).
 */
export function useRunNames(): {
  triggerName: (eventId: string) => string;
  actionName: (actionId: string) => string;
} {
  const client = usePluginClient(AutomationApi);
  const triggers = readyData(client.listTriggers.useGatedQuery({}));
  const actions = readyData(client.listActions.useGatedQuery({}));
  return React.useMemo(() => {
    const triggerNames = new Map(
      (triggers?.items ?? []).map((t) => [t.qualifiedId, t.displayName]),
    );
    const actionNames = new Map(
      (actions?.items ?? []).map((a) => [a.qualifiedId, a.displayName]),
    );
    return {
      triggerName: (eventId) => triggerNames.get(eventId) ?? eventId,
      actionName: (actionId) => actionNames.get(actionId) ?? actionId,
    };
  }, [triggers, actions]);
}
