import React from "react";
import { Link } from "react-router";
import { resolveRoute } from "@checkstack/common";
import { usePluginClient } from "@checkstack/frontend-api";
import { ProblemsApi, problemsRoutes } from "@checkstack/problems-common";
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
    { staleTime: 30_000, placeholderData: (previous) => previous },
  );
  if (read.state === "error") {
    return (
      <p className="text-sm text-muted-foreground" role="status">
        Platform problems couldn&apos;t be loaded.
      </p>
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
    <section aria-label="Platform problems" className="space-y-1.5">
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
        <h2 className="text-sm font-semibold text-muted-foreground">
          Platform problems
        </h2>
        <ul className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
          {shown.map((problem) => (
            <li key={problem.id} className="min-w-0 text-sm">
              <Link
                to={problem.href}
                className="rounded-sm text-foreground underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {problem.title}
              </Link>
            </li>
          ))}
        </ul>
        {more > 0 && (
          <Link
            to={resolveRoute(problemsRoutes.routes.list)}
            className="text-sm text-link underline-offset-2 hover:underline"
          >
            +{more} more
          </Link>
        )}
      </div>
    </section>
  );
};
