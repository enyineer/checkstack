import React from "react";
import { Link } from "react-router";
import {
  accessApiRef,
  useApi,
  usePluginClient,
} from "@checkstack/frontend-api";
import {
  TriageApi,
  triageContract,
  type TriageScope,
  type TriageTask,
} from "@checkstack/triage-common";
import {
  orderTasks,
  taskActionText,
  taskGridColumns,
  taskKindText,
} from "../logic/group.logic";

/** At most this many tasks show; the rest are counted. */
const MAX_TASKS = 6;

const TaskBody: React.FC<{ task: TriageTask; now: Date }> = ({ task, now }) => (
  <>
    <span className="text-xs text-muted-foreground">
      {taskKindText({ task, now })}
    </span>
    <span className="font-semibold">{task.title}</span>
    {task.detail && (
      <span className="line-clamp-2 text-sm text-muted-foreground">
        {task.detail}
      </span>
    )}
    {task.href && (
      <span className="mt-1 text-sm font-medium text-link">
        {taskActionText({ kind: task.kind })}
      </span>
    )}
  </>
);

const TASK_CELL_CLASSES =
  "flex min-w-0 flex-col bg-card px-3.5 py-2.5 text-foreground";

/**
 * The top strip of Home ("Your tasks", PLAN.md M10): your follow-ups (systems
 * you acknowledged or snoozed), upcoming maintenance, your on-call systems,
 * incidents waiting for an update and failed automation runs, in the Home
 * scope. Renders nothing when there is nothing to do, so it never competes
 * with the issues.
 */
export const MyTasksPanel: React.FC<{
  now: Date;
  scope?: TriageScope;
  environmentId?: string | null;
}> = ({ now, scope, environmentId }) => {
  const client = usePluginClient(TriageApi);
  // Tasks are per person (follow-ups, on-call): a guest has none, and the
  // procedure is signed-in only and needs the issues rule (snoozing and
  // following up are personal triage state), so a caller who reads the queue
  // through a team grant alone gets no task strip instead of a refused call.
  const { allowed } = useApi(accessApiRef).useProcedureAccess(
    triageContract.getMyTasks,
  );
  const { data } = client.getMyTasks.useQuery(
    { scope, environmentId },
    {
      enabled: allowed,
      staleTime: 60_000,
      placeholderData: (previous) => previous,
    },
  );
  const tasks = orderTasks({ tasks: data?.tasks ?? [] });
  if (tasks.length === 0) return null;
  const shown = tasks.slice(0, MAX_TASKS);
  const hidden = tasks.length - shown.length;
  return (
    <section aria-label="Your tasks" className="space-y-1.5">
      {/* Hairlines are per-cell right/bottom borders pulled 1px under the
          clipped frame, so an unfilled slot in the last row shows the card,
          not a grey gap background. */}
      <div className="overflow-hidden rounded-md border border-border bg-card">
        <ul className={`-mb-px -mr-px grid ${taskGridColumns({ count: shown.length })}`}>
          {shown.map((task) => (
            <li key={task.id} className="flex border-b border-r border-border">
              {task.href ? (
                <Link
                  to={task.href}
                  className={`${TASK_CELL_CLASSES} w-full hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring`}
                >
                  <TaskBody task={task} now={now} />
                </Link>
              ) : (
                <div className={`${TASK_CELL_CLASSES} w-full`}>
                  <TaskBody task={task} now={now} />
                </div>
              )}
            </li>
          ))}
        </ul>
      </div>
      {hidden > 0 && (
        <p className="text-xs text-muted-foreground">
          {hidden} more {hidden === 1 ? "task" : "tasks"}
        </p>
      )}
    </section>
  );
};
