import React from "react";
import { readyData, usePluginClient } from "@checkstack/frontend-api";
import { AutomationApi } from "@checkstack/automation-common";

/** Shown while the trigger / action lists are still loading (never the id). */
const LOADING_NAME = "…";

/**
 * Display names for trigger event ids and action ids, for the runs pages
 * ("Jira issue lifecycle" instead of `integration-jira.issue_lifecycle`).
 * While the lists load the name is a neutral ellipsis; for a trigger or action
 * whose plugin is no longer installed it is "Unknown trigger" / "Unknown
 * action". A raw id is NEVER the label (see the `checkstack/no-raw-id-display`
 * lint rule).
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
      triggerName: (eventId) =>
        triggerNames.get(eventId) ?? (triggers ? "Unknown trigger" : LOADING_NAME),
      actionName: (actionId) =>
        actionNames.get(actionId) ?? (actions ? "Unknown action" : LOADING_NAME),
    };
  }, [triggers, actions]);
}
