import React, { useMemo } from "react";
import { Link } from "react-router";
import {
  readyData,
  useReportHomeAttentionState,
  usePluginClient,
} from "@checkstack/frontend-api";
import { resolveRoute, loadErrorText } from "@checkstack/common";
import { incidentRoutes } from "@checkstack/incident-common";
import {
  Button,
  cn,
  useNow,
  Panel,
} from "@checkstack/ui";
import { IncidentApi } from "../api";
import { getIncidentSeverityBadge } from "../utils/badges";
import {
  incidentLineView,
  latestUpdateTimes,
  pickHomeIncidents,
} from "./activeIncidentLine.logic";

/** Incidents fetched: enough to rank the worst three, the rest is counted by `total`. */
const FETCH_LIMIT = 20;

/**
 * One compact line per active incident on Home (the triage section's
 * attention insert, between the verdict and Needs attention): reference,
 * title, impact, age and how long since the last update (highlighted once it
 * is overdue). At most 3 lines and an "N more" link. Click opens the incident.
 *
 * Renders nothing while loading, when no incident is active, and for a caller
 * who may not read incidents (never "0 incidents"). A failed read says so
 * with a Retry, because an incident could be hiding behind it. Reports "red"
 * to Home's attention state while any incident is active, so the lower band
 * collapses.
 */
export const HomeActiveIncidentsLine: React.FC = () => {
  const client = usePluginClient(IncidentApi);
  const read = client.listIncidents.useGatedQuery({
    includeResolved: false,
    limit: FETCH_LIMIT,
    offset: 0,
  });
  const page = readyData(read);
  const total = page?.total ?? 0;
  useReportHomeAttentionState({ red: total > 0, loaded: read.state === "ready" });

  const picked = useMemo(
    () => (page ? pickHomeIncidents({ incidents: page.items, total: page.total }) : undefined),
    [page],
  );
  const shownIds = useMemo(() => picked?.shown.map((incident) => incident.id) ?? [], [picked]);
  // One read for the last update of the lines we show; without it (denied or
  // failed) the lines measure from the incident's creation.
  const updates = client.getBulkIncidentUpdates.useGatedQuery(
    { incidentIds: shownIds },
    { enabled: shownIds.length > 0 },
  );
  // Ticks, so "no update for 61m" turns up without a refetch.
  const now = useNow({ intervalMs: 30_000 });
  const lastUpdates = useMemo(() => {
    const data = readyData(updates);
    return data ? latestUpdateTimes({ updates: data.updates }) : new Map<string, Date>();
  }, [updates]);

  if (read.state === "error") {
    return (
      <Panel
        role="alert"
        padding="sm"
        className="flex items-center gap-2 px-3.5 text-sm text-muted-foreground"
      >
        <span>{loadErrorText({ thing: "the incidents" })}</span>
        <span aria-hidden>·</span>
        <Button variant="link" size="sm" onClick={() => void read.refetch()}>
          Retry
        </Button>
      </Panel>
    );
  }
  if (!picked || picked.shown.length === 0) return null;

  return (
    <section
      aria-label="Active incidents"
      data-testid="home-active-incidents"
      className="overflow-hidden rounded-md border border-border bg-card"
    >
      <ul className="divide-y divide-border">
        {picked.shown.map((incident) => {
          const line = incidentLineView({
            incident,
            lastUpdateAt: lastUpdates.get(incident.id),
            now,
          });
          return (
            <li key={line.id}>
              <Link
                to={resolveRoute(incidentRoutes.routes.detail, { incidentId: line.id })}
                className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 px-3.5 py-2 text-sm no-underline hover:bg-hover"
              >
                <span className="shrink-0 font-mono text-xs text-muted-foreground">
                  {line.reference}
                </span>
                <span className="min-w-0 font-medium text-foreground max-sm:line-clamp-2 max-sm:basis-[calc(100%-5rem)] sm:flex-1 sm:truncate">
                  {line.title}
                </span>
                {getIncidentSeverityBadge(line.severity)}
                <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                  {line.ageText}
                </span>
                <span
                  data-stale={line.stale}
                  className={cn(
                    "shrink-0 text-xs tabular-nums",
                    line.stale
                      ? "font-medium text-status-degraded-text"
                      : "text-muted-foreground",
                  )}
                >
                  {line.updateText}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
      {picked.more > 0 && (
        <Link
          to={resolveRoute(incidentRoutes.routes.overview)}
          className="block border-t border-border px-3.5 py-1.5 text-xs text-muted-foreground no-underline hover:bg-hover hover:text-foreground"
        >
          {picked.more} more
        </Link>
      )}
    </section>
  );
};
