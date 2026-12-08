import React from "react";
import { Link } from "react-router";
import { formatDistanceToNow } from "date-fns";
import {
  usePluginClient,
  type SlotContext,
} from "@checkstack/frontend-api";
import { resolveRoute } from "@checkstack/common";
import { SystemTabsSlot } from "@checkstack/catalog-common";
import { AutomationApi, automationRoutes } from "@checkstack/automation-common";
import { LoadingSpinner, QueryErrorState } from "@checkstack/ui";
import { RunStatusPill } from "../pages/run-status-pill";
import { formatDuration } from "../pages/run-duration";
import {
  summarizeSystemRuns,
  systemRunsQueryInput,
} from "../system-hub.logic";

type Props = SlotContext<typeof SystemTabsSlot>;

/**
 * The system hub's Automations tab: the automations that acted on this system
 * (runs whose context is the system), most recently active first, each with
 * its newest runs linking to the run page. The server returns only
 * automations the caller may read (`listKey` post-filter), so a team-scoped
 * reader of the system sees exactly the automations they can open.
 */
export const SystemAutomationsTab: React.FC<Props> = ({ system }) => {
  const client = usePluginClient(AutomationApi);
  // Same key as the tab's state probe, so the badge and the body share it.
  const query = client.listRunsForSystem.useQuery(
    systemRunsQueryInput({ systemId: system.id }),
  );
  if (query.isLoading) {
    return (
      <div className="flex justify-center py-8">
        <LoadingSpinner />
      </div>
    );
  }
  if (query.error) {
    return (
      <QueryErrorState
        error={query.error}
        onRetry={() => void query.refetch()}
      />
    );
  }
  const groups = summarizeSystemRuns({ automations: query.data?.automations });
  return (
    <div className="space-y-4" data-testid="system-automations-tab">
      {groups.map((group) => (
        <section
          key={group.id}
          aria-label={group.name}
          className="rounded-md border border-border bg-card"
        >
          <header className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-border px-4 py-3">
            <Link
              to={resolveRoute(automationRoutes.routes.edit, {
                automationId: group.id,
              })}
              className="text-sm font-semibold text-foreground hover:text-link hover:underline"
            >
              {group.name}
            </Link>
            {!group.enabled && (
              <span className="text-xs text-muted-foreground">Disabled</span>
            )}
            <span className="ml-auto text-xs text-muted-foreground numeric">
              {group.failedCount > 0
                ? `${group.failedCount} failed in the last runs`
                : "No failed runs"}
            </span>
          </header>
          <ul className="divide-y divide-border">
            {group.recentRuns.map((run) => (
              <li key={run.id}>
                <Link
                  to={resolveRoute(automationRoutes.routes.runDetail, {
                    automationId: group.id,
                    runId: run.id,
                  })}
                  className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2 text-sm hover:bg-muted/50"
                >
                  <RunStatusPill status={run.status} />
                  <span className="text-muted-foreground numeric">
                    {formatDistanceToNow(run.startedAt, { addSuffix: true })}
                  </span>
                  <span className="text-muted-foreground numeric">
                    {formatDuration(run.startedAt, run.finishedAt)}
                  </span>
                  {run.errorMessage && (
                    <span className="min-w-0 flex-1 truncate text-muted-foreground">
                      {run.errorMessage}
                    </span>
                  )}
                </Link>
              </li>
            ))}
          </ul>
          {group.hiddenRunCount > 0 && (
            <p className="border-t border-border px-4 py-2 text-xs text-muted-foreground">
              and {group.hiddenRunCount} more{" "}
              <Link
                to={resolveRoute(automationRoutes.routes.runs, {
                  automationId: group.id,
                })}
                className="text-link hover:underline"
              >
                View run history
              </Link>
            </p>
          )}
        </section>
      ))}
    </div>
  );
};
