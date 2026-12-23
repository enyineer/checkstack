import { loadErrorText } from "@checkstack/common";
import type React from "react";
import { Link } from "react-router";
import {
  usePluginClient,
  useText,
  type ReadCoverage,
} from "@checkstack/frontend-api";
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
  SectionCardAction,
  SectionCardList,
  SectionCardMessage,
  SectionCardRow,
  SectionCardSkeletonRows,
  StatusBadge,
  formatRelativeTime,
} from "@checkstack/ui";
import {
  problemsCountLabel,
  type ProblemsView,
} from "../logic/problems-filters.logic";
import {
  problemOpenedWording,
  problemSeverityLabel,
  problemStateLabel,
  problemStateStatus,
  isHeadlineRedundant,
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
  /**
   * Shown when nothing matches. When the read is filtered to what the caller
   * may see (scope `visible`) it is suffixed "you can see": an empty filtered
   * list is never a global all-clear.
   */
  emptyTitle?: string;
  emptyDescription?: string;
  /** The next step offered by the empty state (a link to where problems come from). */
  emptyActions?: React.ReactNode;
  /**
   * How "nothing matches" renders: the full empty state (default), or one
   * muted line where the page around it already says all is well (Home).
   */
  emptyVariant?: "state" | "line";
  /**
   * Render as the body of a surrounding `SectionCard` (Home): rows of the
   * shared row pattern, one-line empty/error messages and skeleton rows, no
   * frame of its own.
   */
  embedded?: boolean;
  /** Word the count line for this view ("15 open"); default "N problems". */
  countView?: ProblemsView;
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
  emptyActions,
  emptyVariant = "state",
  embedded = false,
  countView = "all",
}: ProblemsListProps) {
  const client = usePluginClient(ProblemsApi);
  const read = client.listProblems.useGatedQuery({
    limit,
    offset: 0,
    ...(systemIds ? { systemIds } : {}),
    ...(environmentId === undefined ? {} : { environmentId }),
    ...(states ? { states } : {}),
    ...(kindIds ? { kindIds } : {}),
  });

  // A caller who may not read problems (a guest) gets no list at all.
  if (read.state === "denied" || read.state === "idle") return null;
  if (read.state === "loading") {
    return embedded ? (
      <SectionCardSkeletonRows rows={2} ariaLabel="Loading problems" />
    ) : (
      <LoadingSpinner />
    );
  }
  // A failed read is not "nothing is wrong": never render the empty state for it.
  if (read.state === "error") {
    if (embedded) {
      return (
        <SectionCardMessage
          kind="error"
          action={
            <SectionCardAction onClick={() => void read.refetch()}>
              Retry
            </SectionCardAction>
          }
        >
          {loadErrorText({ thing: "the problems" })}
        </SectionCardMessage>
      );
    }
    return (
      <p className="text-sm text-muted-foreground" role="status">
        {loadErrorText({ thing: "the problems" })}
      </p>
    );
  }
  const data = read.data;
  const problems = data.problems;
  if (problems.length === 0) {
    const title = scopedEmptyTitle({ title: emptyTitle, scope: read.scope });
    if (embedded) return <SectionCardMessage>{title}.</SectionCardMessage>;
    if (emptyVariant === "line") {
      return <p className="text-sm text-muted-foreground">{title}.</p>;
    }
    return (
      <EmptyState
        icon={<DynamicIcon name="CircleExclamationPoint" className="size-10" />}
        title={title}
        description={emptyDescription}
        actions={emptyActions}
      />
    );
  }
  if (embedded) {
    return (
      <>
        <SectionCardList data-testid="problems-list">
          {problems.map((problem) => (
            <SectionCardRow
              key={problem.id}
              to={problem.href}
              leading={
                <DynamicIcon
                  name={problem.icon}
                  className="size-4 shrink-0 text-muted-foreground"
                />
              }
              title={problem.title}
              // The kind is in the icon and usually the title; the meta line adds only the severity.
              secondary={problemSeverityLabel({ severity: problem.severity })}
              trailing={
                <StatusBadge
                  status={problemStateStatus({
                    state: problem.state,
                    severity: problem.severity,
                  })}
                  size="sm"
                  label={problemStateLabel({ state: problem.state })}
                />
              }
            />
          ))}
        </SectionCardList>
        {data.total > problems.length && (
          <SectionCardMessage>
            Showing {problems.length} of {data.total}.
          </SectionCardMessage>
        )}
      </>
    );
  }
  return (
    <div className="space-y-2">
      <p className="text-sm text-muted-foreground" data-testid="problems-count">
        {problemsCountLabel({ total: data.total, view: countView })}
      </p>
      <Card
        className="divide-y divide-border bg-card p-0"
        data-testid="problems-list"
      >
        {problems.map((problem) => (
          <ProblemRow
            key={problem.id}
            problem={problem}
            showAllEnvironments={
              typeof environmentId === "string" &&
              problem.environmentId === null
            }
          />
        ))}
        {data.total > problems.length && (
          <p className="px-4 py-2 text-xs text-muted-foreground">
            Showing {problems.length} of {data.total}.
          </p>
        )}
      </Card>
    </div>
  );
}

/**
 * PURE: the empty headline worded with the read's scope: "No open problems"
 * for a caller who sees everything, "No open problems you can see" when the
 * result is filtered to the caller's grants.
 */
export function scopedEmptyTitle({
  title,
  scope,
}: {
  title: string;
  scope: ReadCoverage;
}): string {
  return scope === "visible" ? `${title} you can see` : title;
}

function ProblemRow({
  problem,
  showAllEnvironments,
}: {
  problem: ProblemSummary;
  showAllEnvironments: boolean;
}) {
  const t = useText();
  const headlineText = problem.headline ? t(problem.headline) : "";
  const headline = isHeadlineRedundant({
    title: problem.title,
    headline: headlineText,
  })
    ? undefined
    : headlineText;
  return (
    <Link
      to={problem.href}
      className="flex items-start gap-3 px-4 py-3 hover:bg-hover sm:items-center"
      data-problem-id={problem.id}
    >
      <DynamicIcon
        name={problem.icon}
        className="size-4 shrink-0 text-muted-foreground"
      />
      <div className="min-w-0 flex-1">
        {/* The title wraps (two lines) so a phone can read it; the kind is
            not repeated here, the icon and the title already say it. */}
        <p className="line-clamp-2 text-sm font-medium [overflow-wrap:anywhere]">
          {problem.title}
        </p>
        {headline && (
          <p
            className="truncate text-xs text-foreground"
            data-testid="problem-row-headline"
          >
            {headline}
          </p>
        )}
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
          <span>
            {problemSeverityLabel({ severity: problem.severity })} ·{" "}
            {problemOpenedWording({ problem }).verb}{" "}
            {formatRelativeTime(problem.openedAt)}
            {problem.flapCount > 0 ? ` · flapped ${problem.flapCount}x` : ""}
          </span>
          {/* Phone: the state sits on the meta line instead of squeezing the title. */}
          <StatusBadge
            status={problemStateStatus({
              state: problem.state,
              severity: problem.severity,
            })}
            size="sm"
            className="sm:hidden"
            label={problemStateLabel({ state: problem.state })}
          />
        </p>
      </div>
      {showAllEnvironments && <Badge variant="outline">All environments</Badge>}
      <StatusBadge
        status={problemStateStatus({
          state: problem.state,
          severity: problem.severity,
        })}
        size="sm"
        className="hidden sm:inline-flex"
        label={problemStateLabel({ state: problem.state })}
      />
    </Link>
  );
}
