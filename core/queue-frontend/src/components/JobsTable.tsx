import { countLabel, formatDuration } from "@checkstack/common";
import type { JobStateDto, JobSummaryDto } from "@checkstack/queue-common";
import {
  cn,
  DataTable,
  type DataTableColumn,
  FormError,
  formatRelativeTime,
  NoValue,
  Pagination,
} from "@checkstack/ui";
import { AlertTriangle } from "lucide-react";
import { JobStatePill } from "./JobStatePill";
import { hasRetried } from "./jobDisplay.logic";

export const PAGE_SIZE = 25;

export interface JobsPage {
  items: JobSummaryDto[];
  /** Null when the queue cannot count them cheaply. */
  total: number | null;
  hasMore: boolean;
}

const formatRelative = (date?: Date) => (date ? formatRelativeTime(date) : <NoValue />);

/** Elapsed job time in the shared compact style ("450 ms", "12.3 s", "2 min 30 s"). */
const jobElapsed = (start?: Date, end?: Date) => {
  if (!start) return <NoValue />;
  const finish = end ?? new Date();
  return formatDuration({
    ms: finish.getTime() - start.getTime(),
    style: "compact",
    fractional: true,
  });
};

/** "in 5 min"; a time that has passed is due "now". */
const formatNextRun = (target?: Date) => {
  if (!target) return <NoValue />;
  return target.getTime() <= Date.now() ? "now" : formatRelativeTime(target);
};

/** One page of the job table; jobs are named by what they do. */
export const JobsTableBody = ({
  data,
  state,
  page,
  onPageChange: setPage,
}: {
  data: JobsPage;
  state: JobStateDto;
  page: number;
  onPageChange: (page: number) => void;
}) => {
  const showFinished = state === "completed" || state === "failed";
  const showError = state === "failed";
  const showState = state === "pending";
  const isSchedule = state === "scheduled";
  const showNextRun =
    isSchedule ||
    state === "pending" ||
    state === "delayed" ||
    state === "waiting";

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
      id: "job",
      header: "Job",
      sortValue: (job) => job.label,
      cell: (job) => <span className="font-medium">{job.label}</span>,
    },
    ...(showState
      ? [
          {
            id: "state",
            header: "State",
            sortValue: (job) => job.state,
            cell: (job) => <JobStatePill label={job.state} />,
          } satisfies DataTableColumn<JobSummaryDto>,
        ]
      : []),
    ...(isSchedule
      ? []
      : [
          {
            id: "added",
            header: "Added",
            sortValue: (job) => job.enqueuedAt.getTime(),
            cell: (job) => (
              <span title={job.enqueuedAt.toString()}>
                {formatRelative(job.enqueuedAt)}
              </span>
            ),
          } satisfies DataTableColumn<JobSummaryDto>,
        ]),
    ...(showNextRun
      ? [
          {
            id: "nextRun",
            header: "Next run",
            sortValue: (job) => job.nextRunAt?.getTime() ?? null,
            cell: (job) => (
              <span title={job.nextRunAt?.toString()}>
                {formatNextRun(job.nextRunAt)}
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
    ...(isSchedule
      ? []
      : [
          {
            id: "attempts",
            header: "Attempts",
            headClassName: "text-right",
            cellClassName: "text-right tabular-nums",
            sortValue: (job) => job.attempts,
            cell: (job) => (
              <span
                className={cn(
                  hasRetried(job.attempts) &&
                    "font-medium text-status-degraded-text",
                )}
              >
                {job.attempts}
              </span>
            ),
          } satisfies DataTableColumn<JobSummaryDto>,
        ]),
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
                <span className="truncate">{job.failedReason ?? <NoValue word="Unknown" />}</span>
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
                  {job.label}
                </span>
                <div className="flex shrink-0 items-center gap-2">
                  {showState && <JobStatePill label={job.state} />}
                  {!isSchedule && (
                    <span
                      className={cn(
                        "text-xs tabular-nums",
                        hasRetried(job.attempts)
                          ? "font-medium text-status-degraded-text"
                          : "text-muted-foreground",
                      )}
                    >
                      {countLabel({ count: job.attempts, singular: "attempt" })}
                    </span>
                  )}
                </div>
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
                {!isSchedule && (
                  <span title={job.enqueuedAt.toString()}>
                    Added {formatRelative(job.enqueuedAt)}
                  </span>
                )}
                {showNextRun && (
                  <span title={job.nextRunAt?.toString()}>
                    Next run {formatNextRun(job.nextRunAt)}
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
