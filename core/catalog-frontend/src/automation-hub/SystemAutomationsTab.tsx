import React from "react";
import { Link } from "react-router";
import {
  usePluginClient,
  type SlotContext,
} from "@checkstack/frontend-api";
import { resolveRoute } from "@checkstack/common";
import { SystemTabsSlot } from "@checkstack/catalog-common";
import { AutomationApi, automationRoutes, runHasStarted } from "@checkstack/automation-common";
import { DateTimeText, LoadingSpinner, NoValue, QueryBoundary, cn, linkClass, standaloneLinkClass, touchTargetHeight } from "@checkstack/ui";
import { RunStatusPill, runElapsed } from "@checkstack/automation-frontend";
import {
  summarizeSystemRuns,
  systemRunsQueryInput,
} from "./system-hub.logic";

type Props = SlotContext<typeof SystemTabsSlot>;

/**
 * The system hub's Automations tab: the automations that acted on this system
 * (runs whose context is the system), most recently active first, each with
 * its newest runs linking to the run page. The server returns only
 * automations the caller may read (`listFilter` post-filter), so a team-scoped
 * reader of the system sees exactly the automations they can open.
 */
export const SystemAutomationsTab: React.FC<Props> = ({ system }) => {
  const client = usePluginClient(AutomationApi);
  // Same key as the tab's state probe, so the badge and the body share it.
  const query = client.listRunsForSystem.useGatedQuery(
    systemRunsQueryInput({ systemId: system.id }),
  );
  return (
    <QueryBoundary
      query={query}
      resource="automation runs"
      loading={
        <div className="flex justify-center py-8">
          <LoadingSpinner />
        </div>
      }
    >
      {(data) => {
        const groups = summarizeSystemRuns({ automations: data.automations });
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
              className={cn(standaloneLinkClass, "text-sm font-semibold")}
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
                  className={cn("flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2 text-sm hover:bg-hover", touchTargetHeight)}
                >
                  <RunStatusPill run={run} />
                  <span className="text-muted-foreground numeric">
                    {runHasStarted(run) ? (
                      <DateTimeText value={run.startedAt} />
                    ) : (
                      <NoValue word="Not started" />
                    )}
                  </span>
                  <span className="text-muted-foreground numeric">
                    {runElapsed(run)}
                  </span>
                  {run.problem && (
                    <span className="min-w-0 flex-1 truncate text-muted-foreground">
                      {run.problem}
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
                className={linkClass}
              >
                View run history
              </Link>
            </p>
          )}
        </section>
      ))}
    </div>
        );
      }}
    </QueryBoundary>
  );
};
