import React, { useMemo, useState } from "react";
import { Link } from "react-router";
import {
  useHomeLastVisit,
  usePluginClient,
  type HomeSectionContext,
} from "@checkstack/frontend-api";
import { ProblemsApi, problemsRoutes } from "@checkstack/problems-common";
import { resolveRoute, type StatusKind } from "@checkstack/common";
import {
  Button,
  CollapsedSectionRow,
  StatusGlyph,
  formatRelativeTime,
} from "@checkstack/ui";
import {
  changedSummary,
  changedWindow,
  groupChanged,
  type ChangedKind,
} from "./changed.logic";

const TITLE = "Changed";

/** The four states: `closed` is what makes "Recovered" visible. */
const ALL_STATES = ["open", "recovering", "flapping", "closed"] as const;

/** New is bad news, Recovered good, Escalated in between. */
const KIND_STATUS: Record<ChangedKind, StatusKind> = {
  new: "down",
  recovered: "up",
  escalated: "degraded",
};

/**
 * Home's "Changed" section (lower band): the problems that opened, recovered
 * or got worse since the visitor's previous Home visit (at most the last
 * 24h), grouped as New / Recovered / Escalated. One read. Renders nothing
 * for a caller who may not read problems, while loading, or when nothing
 * changed; a failed read says so with a Retry, never "nothing changed".
 */
export const HomeChangedSection: React.FC<HomeSectionContext> = ({
  collapsed,
  expand,
}) => {
  const client = usePluginClient(ProblemsApi);
  const lastVisit = useHomeLastVisit();
  // Frozen for the visit so the read's key (and the window) stays put.
  const [mountedAt] = useState(() => new Date());
  const range = useMemo(
    () => changedWindow({ previousVisitAt: lastVisit.previousVisitAt, now: mountedAt }),
    [lastVisit.previousVisitAt, mountedAt],
  );
  const read = client.listProblems.useGatedQuery(
    {
      states: [...ALL_STATES],
      changedSince: range.since.toISOString(),
      limit: 200,
      offset: 0,
    },
    { enabled: lastVisit.loaded },
  );
  const groups = useMemo(
    () =>
      read.state === "ready"
        ? groupChanged({ problems: read.data.problems, since: range.since })
        : [],
    [read, range.since],
  );

  if (read.state === "error") {
    return (
      <div
        role="alert"
        className="flex items-center gap-2 rounded-md border border-border bg-card px-3.5 py-2 text-sm text-muted-foreground"
      >
        <span>{`Couldn't load ${TITLE}`}</span>
        <span aria-hidden>·</span>
        <Button variant="link" size="sm" onClick={() => void read.refetch()}>
          Retry
        </Button>
      </div>
    );
  }
  if (read.state !== "ready" || groups.length === 0) return null;

  if (collapsed) {
    return (
      <CollapsedSectionRow
        title={TITLE}
        summary={changedSummary({ groups })}
        onExpand={expand}
      />
    );
  }

  return (
    <section
      aria-labelledby="home-changed-title"
      data-testid="home-changed"
      className="rounded-lg border border-border bg-card"
    >
      <header className="flex flex-wrap items-baseline justify-between gap-2 border-b border-border px-4 py-2.5">
        <h2 id="home-changed-title" className="text-sm font-semibold text-foreground">
          {TITLE}
        </h2>
        <span className="text-xs text-muted-foreground">{range.label}</span>
      </header>
      <div className="divide-y divide-border">
        {groups.map((group) => (
          <div key={group.kind} className="px-4 py-2.5">
            <h3 className="text-xs font-medium text-muted-foreground">
              {group.label} <span className="tabular-nums">{group.count}</span>
            </h3>
            <ul className="mt-1.5 space-y-1">
              {group.items.map((problem) => (
                <li key={problem.id}>
                  <Link
                    to={problem.href}
                    className="flex min-w-0 items-center gap-2 rounded-sm text-sm text-foreground no-underline hover:underline"
                  >
                    <StatusGlyph status={KIND_STATUS[group.kind]} size={10} />
                    <span className="min-w-0 flex-1 truncate">{problem.title}</span>
                    <span className="shrink-0 text-xs text-muted-foreground">
                      {formatRelativeTime(
                        group.kind === "recovered" && problem.closedAt
                          ? problem.closedAt
                          : problem.openedAt,
                      )}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
            {group.count > group.items.length && (
              <Link
                to={resolveRoute(problemsRoutes.routes.list)}
                className="mt-1.5 inline-block text-xs text-muted-foreground hover:text-foreground"
              >
                {group.count - group.items.length} more
              </Link>
            )}
          </div>
        ))}
      </div>
    </section>
  );
};
