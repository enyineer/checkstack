import React, { useMemo, useState } from "react";
import {
  useHomeLastVisit,
  usePluginClient,
  type HomeSectionContext,
} from "@checkstack/frontend-api";
import { ProblemsApi, problemsRoutes } from "@checkstack/problems-common";
import { resolveRoute, type StatusKind } from "@checkstack/common";
import {
  CollapsedSectionRow,
  SectionCard,
  SectionCardAction,
  SectionCardBlock,
  SectionCardList,
  SectionCardMessage,
  SectionCardRow,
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
      <SectionCard title={TITLE}>
        <SectionCardMessage
          tone="error"
          action={
            <SectionCardAction onClick={() => void read.refetch()}>
              Retry
            </SectionCardAction>
          }
        >
          {`Couldn't load ${TITLE}`}
        </SectionCardMessage>
      </SectionCard>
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
    <SectionCard title={TITLE} data-testid="home-changed" meta={range.label}>
      {groups.map((group) => (
        <SectionCardBlock key={group.kind} heading={group.label} count={group.count}>
          <SectionCardList>
            {group.items.map((problem) => (
              <SectionCardRow
                key={problem.id}
                to={problem.href}
                status={KIND_STATUS[group.kind]}
                title={problem.title}
                trailing={formatRelativeTime(
                  group.kind === "recovered" && problem.closedAt
                    ? problem.closedAt
                    : problem.openedAt,
                )}
              />
            ))}
          </SectionCardList>
          {group.count > group.items.length && (
            <SectionCardMessage
              action={
                <SectionCardAction to={resolveRoute(problemsRoutes.routes.list)}>
                  View all
                </SectionCardAction>
              }
            >
              {group.count - group.items.length} more
            </SectionCardMessage>
          )}
        </SectionCardBlock>
      ))}
    </SectionCard>
  );
};
