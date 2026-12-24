import { countLabel, loadErrorText } from "@checkstack/common";
import React from "react";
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
  LoadingSkeleton,
  MetaLine,
  Pagination,
  QueryErrorState,
  SectionCardAction,
  SectionCardList,
  SectionCardMessage,
  SectionCardRow,
  SectionCardSkeletonRows,
  StatusBadge,
  StatusGlyph,
  cn,
  focusRing,
  formatRelativeTime,
} from "@checkstack/ui";
import {
  problemsCountLabel,
  type ProblemsView,
} from "../logic/problems-filters.logic";
import {
  problemOpenedWording,
  problemSeverityLabel,
  problemSeverityStatus,
  problemStateLabel,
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
  /** Only problems with this text in their title. */
  search?: string;
  /** Rows to show, or rows per page when the list is not embedded (max 200). */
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
  search,
  limit = 50,
  emptyTitle = "No problems",
  emptyDescription = "Nothing is failing here right now.",
  emptyActions,
  emptyVariant = "state",
  embedded = false,
  countView = "all",
}: ProblemsListProps) {
  const client = usePluginClient(ProblemsApi);
  const filters = {
    ...(systemIds ? { systemIds } : {}),
    ...(environmentId === undefined ? {} : { environmentId }),
    ...(states ? { states } : {}),
    ...(kindIds ? { kindIds } : {}),
    ...(search ? { search } : {}),
  };
  // The page belongs to the filters it was opened under: other filters start on page 1.
  const filterKey = JSON.stringify(filters);
  const [paging, setPaging] = React.useState({ filterKey, page: 1 });
  const page = paging.filterKey === filterKey ? paging.page : 1;
  const read = client.listProblems.useGatedQuery({
    limit,
    offset: (page - 1) * limit,
    ...filters,
  });

  // A caller who may not read problems (a guest) gets no list at all.
  if (read.state === "denied" || read.state === "idle") return null;
  if (read.state === "loading") {
    return embedded ? (
      <SectionCardSkeletonRows rows={2} ariaLabel="Loading problems" />
    ) : (
      <LoadingSkeleton kind="table" />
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
      <QueryErrorState
        error={read.error}
        resource="the problems"
        onRetry={() => void read.refetch()}
      />
    );
  }
  const data = read.data;
  const problems = data.problems;
  // The last rows of this page closed while it was open: go to the page that is last now.
  if (problems.length === 0 && data.total > 0 && page > 1) {
    setPaging({ filterKey, page: Math.min(page - 1, Math.ceil(data.total / limit)) });
  }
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
              secondary={<SeverityMark problem={problem} />}
              trailing={<StateBadge problem={problem} />}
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
      </Card>
      {data.total > limit && (
        <Pagination
          noun={{ singular: "problem", plural: "problems" }}
          page={page}
          totalPages={Math.ceil(data.total / limit)}
          onPageChange={(next) => setPaging({ filterKey, page: next })}
        />
      )}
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

/** How bad it is: the one colored thing in a row. A closed problem needs nobody, so it has no color. */
function SeverityMark({ problem }: { problem: ProblemSummary }) {
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap" data-testid="problem-severity">
      <StatusGlyph
        status={
          problem.state === "closed"
            ? "neutral"
            : problemSeverityStatus({ severity: problem.severity })
        }
      />
      {problemSeverityLabel({ severity: problem.severity })}
    </span>
  );
}

function StateBadge({ problem, className }: { problem: ProblemSummary; className?: string }) {
  return (
    <StatusBadge
      status="neutral"
      size="sm"
      className={className}
      label={problemStateLabel({ state: problem.state })}
    />
  );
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
  // What is wrong stops being news once the problem is closed.
  const headline =
    problem.state === "closed" ||
    isHeadlineRedundant({ title: problem.title, headline: headlineText })
      ? undefined
      : headlineText;
  return (
    <Link
      to={problem.href}
      className={cn("flex items-start gap-3 px-4 py-3 hover:bg-hover sm:items-center", focusRing)}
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
            className="line-clamp-2 text-xs text-foreground [overflow-wrap:anywhere] sm:line-clamp-1"
            data-testid="problem-row-headline"
          >
            {headline}
          </p>
        )}
        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
          <MetaLine
            className="text-xs"
            facts={[
              <SeverityMark key="severity" problem={problem} />,
              `${problemOpenedWording({ problem }).verb} ${formatRelativeTime(problem.openedAt)}`,
              problem.flapCount > 0 && `came back ${countLabel({ count: problem.flapCount, singular: "time" })}`,
            ]}
          />
          {/* Phone: the state sits on the meta line instead of squeezing the title. */}
          <StateBadge problem={problem} className="sm:hidden" />
        </div>
      </div>
      {showAllEnvironments && <Badge variant="outline">All environments</Badge>}
      <StateBadge problem={problem} className="hidden sm:inline-flex" />
    </Link>
  );
}
