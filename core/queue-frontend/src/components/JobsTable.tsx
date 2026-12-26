import { formatDuration } from "@checkstack/common";
import type { JobStateDto, JobSummaryDto } from "@checkstack/queue-common";
import {
  cn,
  DataTable,
  type ListColumns,
  type ListFactColumn,
  formatRelativeTime,
  NoValue,
  Pagination,
  timeColumn,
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

/** "in 5 min"; a run that is due says "now", never "just now", which reads as past. */
const formatNextRun = (target?: Date) => {
  if (!target) return <NoValue />;
  const text = formatRelativeTime(target);
  return target.getTime() <= Date.now() || text === "just now" ? "now" : text;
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
  // case we synthesize totalPages from hasMore so the next button stays usable.
  const totalPages =
    data.total === null
      ? data.hasMore
        ? page + 1
        : page
      : Math.max(1, Math.ceil(data.total / PAGE_SIZE));

  const columns: ListColumns<JobSummaryDto> = {
    name: {
      id: "job",
      text: (job) => job.label,
      description: showError
        ? (job) => (
            <span
              className="flex items-start gap-1.5 text-status-down-text"
              title={job.failedReason}
            >
              <AlertTriangle
                className="mt-0.5 size-3.5 shrink-0"
                aria-hidden
              />
              <span className="line-clamp-3 whitespace-normal [overflow-wrap:anywhere]">
                {job.failedReason ?? <NoValue word="Unknown" />}
              </span>
            </span>
          )
        : undefined,
      width: "16rem",
    },
    status: showState
      ? {
          id: "state",
          sortValue: (job) => job.state,
          cell: (job) => <JobStatePill state={job.state} />,
        }
      : undefined,
    facts: [
      ...(isSchedule
        ? []
        : [
            {
              id: "attempts",
              header: "Tries",
              priority: "high",
              card: true,
              width: "6rem",
              numeric: true,
              sortValue: (job: JobSummaryDto) => job.attempts,
              cell: (job: JobSummaryDto) => (
                <span
                  className={cn(
                    hasRetried(job.attempts) &&
                      "font-medium text-status-degraded-text",
                  )}
                >
                  {job.attempts}
                </span>
              ),
            } satisfies ListFactColumn<JobSummaryDto>,
            timeColumn<JobSummaryDto>({
              id: "added",
              header: "Added",
              value: (job) => job.enqueuedAt,
              card: !showFinished,
              priority: showFinished ? "low" : "medium",
            }),
          ]),
      ...(showNextRun
        ? [
            {
              id: "nextRun",
              header: "Next run",
              priority: "high",
              card: true,
              width: "8rem",
              sortValue: (job: JobSummaryDto) => job.nextRunAt?.getTime(),
              cell: (job: JobSummaryDto) => (
                <span title={job.nextRunAt?.toString()}>
                  {formatNextRun(job.nextRunAt)}
                </span>
              ),
            } satisfies ListFactColumn<JobSummaryDto>,
          ]
        : []),
      ...(state === "active"
        ? [
            {
              id: "runningFor",
              header: "Running for",
              priority: "high",
              card: true,
              width: "8rem",
              numeric: true,
              sortValue: (job: JobSummaryDto) =>
                job.startedAt ? Date.now() - job.startedAt.getTime() : undefined,
              cell: (job: JobSummaryDto) => jobElapsed(job.startedAt),
            } satisfies ListFactColumn<JobSummaryDto>,
          ]
        : []),
      ...(showFinished
        ? [
            {
              id: "duration",
              header: "Duration",
              priority: "medium",
              card: true,
              width: "8rem",
              numeric: true,
              sortValue: (job: JobSummaryDto) =>
                job.startedAt && job.finishedAt
                  ? job.finishedAt.getTime() - job.startedAt.getTime()
                  : undefined,
              cell: (job: JobSummaryDto) =>
                jobElapsed(job.startedAt, job.finishedAt),
            } satisfies ListFactColumn<JobSummaryDto>,
            timeColumn<JobSummaryDto>({
              id: "finished",
              header: "Finished",
              value: (job) => job.finishedAt,
              priority: "high",
            }),
          ]
        : []),
    ],
  };

  return (
    <div className="space-y-3">
      {/* No own surface: the enclosing QueueStatusCard provides it. */}
      <DataTable
        noun={{ singular: "job", plural: "jobs" }}
        data={data.items}
        columns={columns}
        getRowId={(job) => `${job.name}/${job.consumerGroup ?? ""}/${job.id}`}
        surface={false}
        sortable={false}
      />
      <Pagination
        noun={{ singular: "job", plural: "jobs" }}
        page={page}
        totalPages={totalPages}
        onPageChange={setPage}
        total={data.total ?? undefined}
        showTotal={data.total !== null}
      />
    </div>
  );
};
