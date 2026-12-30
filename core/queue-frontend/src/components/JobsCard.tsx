import { useState } from "react";
import { readyData, usePluginClient } from "@checkstack/frontend-api";
import { QueueApi, type JobStateDto } from "@checkstack/queue-common";
import {
  EmptyState,
  QueryBoundary,
  SegmentedControl,
  Spinner,
  SettingsSection,
  useStepBackFromEmptyPage,
} from "@checkstack/ui";
import { JobsTableBody, PAGE_SIZE } from "./JobsTable";
import { JOB_STATE_LABEL } from "./queueWording.logic";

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

const SHOWN_STATES = ["scheduled", "pending", "active", "failed", "completed"] as const;

const JobsTable = ({ state }: { state: JobStateDto }) => {
  const queueClient = usePluginClient(QueueApi);
  const [page, setPage] = useState(1);
  const jobsQuery = queueClient.listJobs.useGatedQuery(
    { state, offset: (page - 1) * PAGE_SIZE, limit: PAGE_SIZE },
    { refetchInterval: REFRESH_INTERVAL_MS },
  );
  const data = readyData(jobsQuery);
  const isEmptyLaterPage = page > 1 && data?.items.length === 0;
  useStepBackFromEmptyPage({
    isEmptyLaterPage,
    page,
    total: data?.total ?? null,
    pageSize: PAGE_SIZE,
    onPageChange: setPage,
  });
  return (
    <QueryBoundary
      query={jobsQuery}
      resource="jobs"
      loading={<Spinner label="Loading…" />}
      isEmpty={(result) => page === 1 && result.items.length === 0}
      empty={<EmptyState title={EMPTY_TITLE[state]} />}
    >
      {(data) => <JobsTableBody data={data} state={state} page={page} onPageChange={setPage} />}
    </QueryBoundary>
  );
};

/** The jobs by state. What a job carries is never shown: it can hold secrets. */
export const JobsCard = () => {
  const [state, setState] = useState<(typeof SHOWN_STATES)[number]>("scheduled");
  return (
    <SettingsSection id="jobs" title="Jobs">
      <div className="space-y-3">
        {/* A segmented control, not tabs: the page already has section tabs. */}
        <SegmentedControl
          ariaLabel="Job state"
          options={SHOWN_STATES.map((value) => ({ value, label: JOB_STATE_LABEL[value] }))}
          value={state}
          onValueChange={setState}
        />
        <JobsTable key={state} state={state} />
      </div>
    </SettingsSection>
  );
};
