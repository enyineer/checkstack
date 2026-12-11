import { Link } from "react-router";
import { usePluginClient } from "@checkstack/frontend-api";
import {
  ProblemsApi,
  type ProblemState,
  type ProblemSummary,
} from "@checkstack/problems-common";
import {
  Badge,
  Card,
  DynamicIcon,
  EmptyState,
  LoadingSpinner,
  StatusPill,
  formatRelativeTime,
} from "@checkstack/ui";
import {
  problemOpenedWording,
  problemSeverityLabel,
  problemStateLabel,
  problemStateStatus,
} from "../logic/problem-display.logic";

export interface ProblemsListProps {
  /** Only these systems (a system page passes its own id). */
  systemIds?: string[];
  /**
   * Environment filter: an id shows that environment plus problems not tied
   * to one (marked "All environments"); null shows only env-less ones.
   */
  environmentId?: string | null;
  /** Default: open, recovering and flapping. */
  states?: ProblemState[];
  kindIds?: string[];
  /** Rows to show (max 200). */
  limit?: number;
  /** Shown when nothing matches. */
  emptyTitle?: string;
  emptyDescription?: string;
  /**
   * How "nothing matches" renders: the full empty state (default), or one
   * muted line where the page around it already says all is well (Home).
   */
  emptyVariant?: "state" | "line";
}

/**
 * The problems the caller can read, newest first, each linking to its
 * permalink page. Reusable: the problems page, a system's Problems tab and
 * other plugins render this same component.
 *
 * ```tsx
 * <ProblemsList systemIds={[system.id]} environmentId={environmentId} />
 * ```
 */
export function ProblemsList({
  systemIds,
  environmentId,
  states,
  kindIds,
  limit = 50,
  emptyTitle = "No problems",
  emptyDescription = "Nothing is failing here right now.",
  emptyVariant = "state",
}: ProblemsListProps) {
  const client = usePluginClient(ProblemsApi);
  const { data, isLoading, isError } = client.listProblems.useQuery({
    limit,
    offset: 0,
    ...(systemIds ? { systemIds } : {}),
    ...(environmentId === undefined ? {} : { environmentId }),
    ...(states ? { states } : {}),
    ...(kindIds ? { kindIds } : {}),
  });

  if (isLoading) return <LoadingSpinner />;
  // A failed read is not "nothing is wrong": never render the empty state for it.
  if (isError) {
    return (
      <p className="text-sm text-muted-foreground" role="status">
        Problems could not be loaded.
      </p>
    );
  }
  const problems = data?.problems ?? [];
  if (problems.length === 0) {
    if (emptyVariant === "line") {
      return <p className="text-sm text-muted-foreground">{emptyTitle}.</p>;
    }
    return <EmptyState title={emptyTitle} description={emptyDescription} />;
  }
  return (
    <Card className="divide-y divide-border bg-card p-0" data-testid="problems-list">
      {problems.map((problem) => (
        <ProblemRow
          key={problem.id}
          problem={problem}
          showAllEnvironments={typeof environmentId === "string" && problem.environmentId === null}
        />
      ))}
      {data && data.total > problems.length && (
        <p className="px-4 py-2 text-xs text-muted-foreground">
          Showing {problems.length} of {data.total}.
        </p>
      )}
    </Card>
  );
}

function ProblemRow({
  problem,
  showAllEnvironments,
}: {
  problem: ProblemSummary;
  showAllEnvironments: boolean;
}) {
  return (
    <Link
      to={problem.href}
      className="flex items-center gap-3 px-4 py-3 hover:bg-hover"
      data-problem-id={problem.id}
    >
      <DynamicIcon name={problem.icon} className="size-4 shrink-0 text-muted-foreground" />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">{problem.title}</p>
        <p className="truncate text-xs text-muted-foreground">
          {problem.kindLabel} · {problemSeverityLabel({ severity: problem.severity })} ·{" "}
          {problemOpenedWording({ problem }).verb}{" "}
          {formatRelativeTime(problem.openedAt)}
          {problem.flapCount > 0 ? ` · flapped ${problem.flapCount}x` : ""}
        </p>
      </div>
      {showAllEnvironments && <Badge variant="outline">All environments</Badge>}
      <StatusPill status={problemStateStatus({ state: problem.state })} size="sm">
        {problemStateLabel({ state: problem.state })}
      </StatusPill>
    </Link>
  );
}
