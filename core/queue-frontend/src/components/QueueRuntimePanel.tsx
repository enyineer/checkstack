import { countLabel, formatDuration } from "@checkstack/common";
import { useState } from "react";
import { readyData, usePluginClient } from "@checkstack/frontend-api";
import {
  QueueApi,
  jobStateToKind,
  type JobStateDto,
  type JobSummaryDto,
} from "@checkstack/queue-common";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  cn,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  InstanceScopeBanner,
  Pagination,
  DataTable,
  type DataTableColumn,
  SegmentedControl,
  EmptyState,
  QueryErrorState,
  formatRelativeTime,
  QueryBoundary,
  FormError,
  Spinner,
} from "@checkstack/ui";
import { CountTile } from "./CountTile";
import { JobStatePill } from "./JobStatePill";
import {
  hasRetried,
  humanizeConsumerGroup,
  humanizeQueueName,
} from "./jobDisplay.logic";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Hourglass,
  Loader2,
} from "lucide-react";

const REFRESH_INTERVAL_MS = 5000;
const PAGE_SIZE = 25;

const formatRelative = (date?: Date) =>
  date ? formatRelativeTime(date) : "—";

/** Elapsed job time in the shared compact style ("450ms", "12.3s", "2m 30s"). */
const jobElapsed = (start?: Date, end?: Date) => {
  if (!start) return "—";
  const finish = end ?? new Date();
  return formatDuration({
    ms: finish.getTime() - start.getTime(),
    style: "compact",
    fractional: true,
  });
};

const formatCountdown = (target?: Date) => {
  if (!target) return "—";
  const ms = target.getTime() - Date.now();
  if (ms <= 0) return "now";
  const sec = Math.round(ms / 1000);
  if (sec < 60) return `in ${sec}s`;
  const min = Math.round(sec / 60);
  if (min < 60) return `in ${min}m`;
  const hr = Math.round(min / 60);
  if (hr < 24) return `in ${hr}h`;
  return `in ${Math.round(hr / 24)}d`;
};

interface JobsTableProps {
  state: JobStateDto;
}

const JobsTable = ({ state }: JobsTableProps) => {
  const queueClient = usePluginClient(QueueApi);
  const [page, setPage] = useState(1);
  const offset = (page - 1) * PAGE_SIZE;

  const jobsQuery = queueClient.listJobs.useGatedQuery(
    { state, offset, limit: PAGE_SIZE },
    { refetchInterval: REFRESH_INTERVAL_MS },
  );

  return (
    <QueryBoundary
      query={jobsQuery}
      resource="jobs"
      loading={<Spinner label="Loading…" />}
      isEmpty={(data) => data.items.length === 0}
      empty={<EmptyState title={`No ${state} jobs.`} />}
    >
      {(data) => (
        <JobsTableBody
          data={data}
          state={state}
          page={page}
          onPageChange={setPage}
        />
      )}
    </QueryBoundary>
  );
};

const JobsTableBody = ({
  data,
  state,
  page,
  onPageChange: setPage,
}: {
  data: Awaited<
    ReturnType<ReturnType<typeof usePluginClient<typeof QueueApi>>["listJobs"]["call"]>
  >;
  state: JobStateDto;
  page: number;
  onPageChange: (page: number) => void;
}) => {
  const showFinished = state === "completed" || state === "failed";
  const showError = state === "failed";
  const showState = state === "pending";
  const showNextRun =
    state === "pending" || state === "delayed" || state === "waiting";

  // total may be null for backends that can't compute it cheaply; in that
  // case we synthesise totalPages from hasMore so the next button stays usable.
  const totalPages =
    data.total === null
      ? data.hasMore
        ? page + 1
        : page
      : Math.max(1, Math.ceil(data.total / PAGE_SIZE));

  const columns: DataTableColumn<JobSummaryDto>[] = [
    {
      id: "queue",
      header: "Queue",
      sortValue: (job) => humanizeQueueName({ name: job.name }),
      cell: (job) => humanizeQueueName({ name: job.name }),
    },
    {
      id: "consumer",
      header: "Consumer",
      sortValue: (job) => humanizeConsumerGroup({ group: job.consumerGroup }),
      cell: (job) => (
        <span title={job.consumerGroup}>
          {humanizeConsumerGroup({ group: job.consumerGroup })}
        </span>
      ),
    },
    ...(showState
      ? [
          {
            id: "state",
            header: "State",
            sortValue: (job) => (job.recurring ? "Recurring" : job.state),
            cell: (job) => (
              <JobStatePill label={job.recurring ? "Recurring" : job.state} />
            ),
          } satisfies DataTableColumn<JobSummaryDto>,
        ]
      : []),
    {
      id: "enqueued",
      header: "Enqueued",
      sortValue: (job) => job.enqueuedAt.getTime(),
      cell: (job) => (
        <span title={job.enqueuedAt.toString()}>
          {formatRelative(job.enqueuedAt)}
        </span>
      ),
    },
    ...(showNextRun
      ? [
          {
            id: "nextRun",
            header: "Next run",
            sortValue: (job) => job.nextRunAt?.getTime() ?? null,
            cell: (job) => (
              <span title={job.nextRunAt?.toString()}>
                {formatCountdown(job.nextRunAt)}
              </span>
            ),
          } satisfies DataTableColumn<JobSummaryDto>,
        ]
      : []),
    ...(state === "active"
      ? [
          {
            id: "runningFor",
            header: "Running for",
            sortValue: (job) =>
              job.startedAt ? Date.now() - job.startedAt.getTime() : null,
            cell: (job) => jobElapsed(job.startedAt),
          } satisfies DataTableColumn<JobSummaryDto>,
        ]
      : []),
    ...(showFinished
      ? [
          {
            id: "finished",
            header: "Finished",
            sortValue: (job) => job.finishedAt?.getTime() ?? null,
            cell: (job) => (
              <span title={job.finishedAt?.toString()}>
                {formatRelative(job.finishedAt)}
              </span>
            ),
          } satisfies DataTableColumn<JobSummaryDto>,
          {
            id: "duration",
            header: "Duration",
            sortValue: (job) =>
              job.startedAt && job.finishedAt
                ? job.finishedAt.getTime() - job.startedAt.getTime()
                : null,
            cell: (job) => jobElapsed(job.startedAt, job.finishedAt),
          } satisfies DataTableColumn<JobSummaryDto>,
        ]
      : []),
    {
      id: "attempts",
      header: "Attempts",
      headClassName: "text-right",
      cellClassName: "text-right tabular-nums",
      sortValue: (job) => job.attempts,
      cell: (job) => (
        <span
          className={cn(
            hasRetried(job.attempts) && "font-medium text-status-degraded-text",
          )}
        >
          {job.attempts}
        </span>
      ),
    },
    ...(showError
      ? [
          {
            id: "error",
            header: "Error",
            cellClassName: "max-w-[280px] text-status-down-text",
            cell: (job) => (
              <span className="flex items-center gap-1.5" title={job.failedReason}>
                <AlertTriangle
                  className="h-3.5 w-3.5 shrink-0 text-status-down-text"
                  aria-hidden
                />
                <span className="truncate">{job.failedReason ?? "—"}</span>
              </span>
            ),
          } satisfies DataTableColumn<JobSummaryDto>,
        ]
      : []),
  ];

  return (
    <div className="space-y-3">
      {/* No own surface: the enclosing QueueRuntimePanel Card provides it. */}
      <DataTable
        noun={{ singular: "job", plural: "jobs" }}
        data={data.items}
        columns={columns}
        getRowId={(job) => `${job.name}/${job.consumerGroup ?? ""}/${job.id}`}
        surface={false}
        renderMobileCard={(job) => (
          <div
            className={cn(
              "rounded-lg border bg-card p-[var(--d-pad)]",
              // The failed-jobs list marks each card with the down border:
              // colour reserved for the one signal that needs it.
              showError ? "border-status-down" : "border-border",
            )}
          >
            <div>
              <div className="flex items-start justify-between gap-2">
                <span className="min-w-0 font-medium [overflow-wrap:anywhere]">
                  {humanizeQueueName({ name: job.name })}
                </span>
                <div className="flex shrink-0 items-center gap-2">
                  {showState && (
                    <JobStatePill
                      label={job.recurring ? "Recurring" : job.state}
                    />
                  )}
                  <span
                    className={cn(
                      "text-xs tabular-nums",
                      hasRetried(job.attempts)
                        ? "font-medium text-status-degraded-text"
                        : "text-muted-foreground",
                    )}
                  >
                    {job.attempts} attempt{job.attempts === 1 ? "" : "s"}
                  </span>
                </div>
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
                <span title={job.consumerGroup}>
                  {humanizeConsumerGroup({ group: job.consumerGroup })}
                </span>
                <span title={job.enqueuedAt.toString()}>
                  Enqueued {formatRelative(job.enqueuedAt)}
                </span>
                {showNextRun && (
                  <span title={job.nextRunAt?.toString()}>
                    Next {formatCountdown(job.nextRunAt)}
                  </span>
                )}
                {state === "active" && (
                  <span>Running {jobElapsed(job.startedAt)}</span>
                )}
                {showFinished && (
                  <span title={job.finishedAt?.toString()}>
                    Finished {formatRelative(job.finishedAt)}
                  </span>
                )}
                {showFinished && (
                  <span>
                    Took {jobElapsed(job.startedAt, job.finishedAt)}
                  </span>
                )}
              </div>
              {showError && job.failedReason && (
                <FormError
                  className="mt-1 flex items-start gap-1.5 text-xs"
                  title={job.failedReason}
                >
                  <AlertTriangle
                    className="mt-0.5 h-3.5 w-3.5 shrink-0 text-status-down-text"
                    aria-hidden
                  />
                  <span className="break-words">{job.failedReason}</span>
                </FormError>
              )}
            </div>
          </div>
        )}
      />
      <Pagination
        page={page}
        totalPages={totalPages}
        onPageChange={setPage}
        total={data.total ?? undefined}
        showTotal={data.total !== null}
      />
    </div>
  );
};

/**
 * Jobs that were due while the platform was not running, and had become too old
 * to be useful. Nothing to do for the operator, but it answers "why did nobody
 * get a message about that?".
 */
const SkippedJobsAlert = ({
  skipped,
}: {
  skipped: Awaited<
    ReturnType<ReturnType<typeof usePluginClient<typeof QueueApi>>["getStats"]["call"]>
  >["skipped"];
}) => {
  const total = skipped.reduce((sum, entry) => sum + entry.count, 0);
  return (
    <Alert variant="info">
      <AlertTitle>
        {countLabel({ count: total, singular: "old job" })} not run in the last
        week
      </AlertTitle>
      <AlertDescription>
        They waited too long, usually because the platform was not running.
        Messages, pages and automations about the past are left out; cleanups
        always run.
        <ul className="mt-2 space-y-0.5">
          {skipped.map((entry) => (
            <li key={`${entry.queue}/${entry.consumerGroup}`}>
              {humanizeConsumerGroup({ group: entry.consumerGroup })}:{" "}
              {entry.count} (the oldest from{" "}
              <span title={entry.oldestDueAt.toString()}>
                {formatRelative(entry.oldestDueAt)}
              </span>
              )
            </li>
          ))}
        </ul>
      </AlertDescription>
    </Alert>
  );
};

const SUB_TABS = [
  { id: "pending", label: "Pending" },
  { id: "active", label: "Active" },
  { id: "failed", label: "Recent failed" },
  { id: "completed", label: "Recent completed" },
] as const;

/**
 * Queue runtime panel. Aggregated counts, then a paginated tabbed listing
 * of Active / Recent failed / Recent completed jobs. Job payloads are
 * deliberately not surfaced — they may carry secrets.
 */
export const QueueRuntimePanel = () => {
  const queueClient = usePluginClient(QueueApi);
  const statsRead = queueClient.getStats.useGatedQuery(undefined, {
    refetchInterval: REFRESH_INTERVAL_MS,
  });
  const stats = readyData(statsRead);
  const isLoading = statsRead.state === "loading";
  const [activeSubTab, setActiveSubTab] = useState<JobStateDto>("pending");

  return (
    <div className="space-y-4">
      <InstanceScopeBanner
        scope={stats?.scope ?? "instance"}
        subject="Queue"
        recommendation="Switch to a Redis-backed queue (e.g. BullMQ) for cluster-wide visibility."
      />

      {stats && stats.skipped.length > 0 && (
        <SkippedJobsAlert skipped={stats.skipped} />
      )}

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Activity className="h-5 w-5" />
            Queue runtime
          </CardTitle>
          <CardDescription>
            Live aggregated job counts. Refreshes every{" "}
            {REFRESH_INTERVAL_MS / 1000}s.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          {statsRead.state === "error" ? (
            <QueryErrorState
              error={statsRead.error}
              onRetry={() => {
                void statsRead.refetch();
              }}
              resource="queue stats"
            />
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
              <CountTile
                label="Pending"
                value={isLoading ? undefined : stats?.pending}
                icon={Clock}
                status={jobStateToKind({ state: "pending" })}
              />
              <CountTile
                label="Delayed"
                value={isLoading ? undefined : stats?.delayed}
                icon={Hourglass}
                status={jobStateToKind({ state: "delayed" })}
              />
              <CountTile
                label="Processing"
                value={isLoading ? undefined : stats?.processing}
                icon={Loader2}
                status={jobStateToKind({ state: "active" })}
              />
              <CountTile
                label="Completed"
                value={isLoading ? undefined : stats?.completed}
                icon={CheckCircle2}
                status={jobStateToKind({ state: "completed" })}
              />
              <CountTile
                label="Failed"
                value={isLoading ? undefined : stats?.failed}
                icon={AlertTriangle}
                status={jobStateToKind({ state: "failed" })}
              />
            </div>
          )}

          <div className="space-y-3">
            {/* A segmented control, not tabs: the page already has its own
                section tabs (Queue / Cache), and a second tab row reads as a
                second page level. */}
            <SegmentedControl
              ariaLabel="Job state"
              options={SUB_TABS.map((t) => ({ value: t.id, label: t.label }))}
              value={activeSubTab}
              onValueChange={(id) => setActiveSubTab(id as JobStateDto)}
            />
            <JobsTable state={activeSubTab} />
          </div>
        </CardContent>
      </Card>
    </div>
  );
};
