import React from "react";
import { usePluginClient } from "@checkstack/frontend-api";
import { AutomationApi } from "@checkstack/automation-common";

/**
 * Display names for trigger event ids and action ids, for the runs pages
 * ("Jira issue lifecycle" instead of `integration-jira.issue_lifecycle`).
 * Falls back to the raw id while loading or for an uninstalled plugin.
 */
export function useRunNames(): {
  triggerName: (eventId: string) => string;
  actionName: (actionId: string) => string;
} {
  const client = usePluginClient(AutomationApi);
  const triggers = client.listTriggers.useGatedQuery({});
  const actions = client.listActions.useGatedQuery({});
  return React.useMemo(() => {
    const triggerNames = new Map(
      (triggers.data?.items ?? []).map((t) => [t.qualifiedId, t.displayName]),
    );
    const actionNames = new Map(
      (actions.data?.items ?? []).map((a) => [a.qualifiedId, a.displayName]),
    );
    return {
      triggerName: (eventId) => triggerNames.get(eventId) ?? eventId,
      actionName: (actionId) => actionNames.get(actionId) ?? actionId,
    };
  }, [triggers.data, actions.data]);
}
