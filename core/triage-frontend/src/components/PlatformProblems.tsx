import React from "react";
import { resolveRoute, loadErrorText } from "@checkstack/common";
import { usePluginClient } from "@checkstack/frontend-api";
import { ProblemsApi, problemsRoutes } from "@checkstack/problems-common";
import {
  Badge,
  SectionCard,
  SectionCardAction,
  SectionCardList,
  SectionCardMessage,
  SectionCardRow,
  formatRelativeTime,
} from "@checkstack/ui";
import { dedupePlatformProblems } from "../logic/attention-rows.logic";

/** Platform problems shown on Home; the rest are one click away. */
export const PLATFORM_PROBLEMS_LIMIT = 5;

/**
 * Platform problems (E): open problems that belong to NO system (queue lag, a
 * failing GitOps sync, a webhook endpoint), which the per-system table cannot
 * show. At most five, hidden when there are none or the caller may not read
 * problems; a failed read says so. Never repeats a problem of a system the
 * table already lists.
 */
export const PlatformProblems: React.FC<{
  environmentId: string | null | undefined;
  /** Systems the table lists (a problem of one of them is already shown). */
  tableSystemIds: ReadonlySet<string>;
}> = ({ environmentId, tableSystemIds }) => {
  const client = usePluginClient(ProblemsApi);
  const read = client.listProblems.useGatedQuery(
    {
      // One over the limit so "more" can be said honestly after the dedupe.
      limit: PLATFORM_PROBLEMS_LIMIT + 1,
      offset: 0,
      withoutSystem: true,
      states: ["open", "recovering", "flapping"],
      ...(environmentId ? { environmentId } : {}),
    },
    { staleTime: 30_000, keepPrevious: true },
  );
  if (read.state === "error") {
    return (
      <SectionCard title="Platform problems">
        <SectionCardMessage
          kind="error"
          action={
            <SectionCardAction onClick={() => void read.refetch()}>
              Retry
            </SectionCardAction>
          }
        >
          {loadErrorText({ thing: "the platform problems" })}
        </SectionCardMessage>
      </SectionCard>
    );
  }
  if (read.state !== "ready") return null;
  const all = dedupePlatformProblems({
    problems: read.data.problems,
    tableSystemIds,
    limit: Number.MAX_SAFE_INTEGER,
  });
  if (all.length === 0) return null;
  const shown = all.slice(0, PLATFORM_PROBLEMS_LIMIT);
  const more = Math.max(0, read.data.total - shown.length);
  return (
    <SectionCard
      title="Platform problems"
      badge={<Badge variant="secondary">{read.data.total}</Badge>}
      meta="Not tied to a system"
      action={
        more > 0 && (
          <SectionCardAction to={resolveRoute(problemsRoutes.routes.list)}>
            +{more} more
          </SectionCardAction>
        )
      }
    >
      <SectionCardList>
        {shown.map((problem) => (
          <SectionCardRow
            key={problem.id}
            to={problem.href}
            title={problem.title}
            trailing={formatRelativeTime(problem.openedAt)}
          />
        ))}
      </SectionCardList>
    </SectionCard>
  );
};
