import { countLabel } from "@checkstack/common";
import { useState } from "react";
import { readyData, usePluginClient } from "@checkstack/frontend-api";
import {
  QueueApi,
  jobStateToKind,
  type JobStateDto,
} from "@checkstack/queue-common";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  InstanceScopeBanner,
  SegmentedControl,
  EmptyState,
  QueryErrorState,
  formatRelativeTime,
  QueryBoundary,
  Spinner,
} from "@checkstack/ui";
import { CountTile } from "./CountTile";
import { JobsTableBody, PAGE_SIZE } from "./JobsTable";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Hourglass,
  Loader2,
} from "lucide-react";

const REFRESH_INTERVAL_MS = 5000;

const EMPTY_TITLE: Record<JobStateDto, string> = {
  scheduled: "No scheduled jobs.",
  pending: "No jobs are waiting.",
  waiting: "No jobs are waiting.",
  delayed: "No jobs are waiting.",
  active: "No jobs are running.",
  completed: "No jobs have finished yet.",
  failed: "No jobs have failed.",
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
      empty={<EmptyState title={EMPTY_TITLE[state]} />}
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
        Messages, on-call alerts and automations about the past are left out; cleanups
        always run.
        <ul className="mt-2 space-y-0.5">
          {skipped.map((entry) => (
            <li key={`${entry.queue}/${entry.consumerGroup}`}>
              {entry.label}:{" "}
              {entry.count} (the oldest from{" "}
              <span title={entry.oldestDueAt.toString()}>
                {formatRelativeTime(entry.oldestDueAt)}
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
  { id: "scheduled", label: "Scheduled" },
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
  const [activeSubTab, setActiveSubTab] = useState<JobStateDto>("scheduled");

  return (
    <div className="space-y-4">
      <InstanceScopeBanner
        scope={stats?.scope}
        subject="queue"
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
            How many jobs there are right now. Updates every few seconds.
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
