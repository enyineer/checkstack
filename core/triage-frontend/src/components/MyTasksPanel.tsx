import React from "react";
import { Link } from "react-router";
import { usePluginClient } from "@checkstack/frontend-api";
import {
  TriageApi,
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
  // through a team grant alone gets no task strip (the read is `denied`)
  // instead of a refused call.
  const read = client.getMyTasks.useGatedQuery(
    { scope, environmentId },
    {
      staleTime: 60_000,
      placeholderData: (previous) => previous,
    },
  );
  if (read.state === "error") {
    // Not "nothing to do": the strip could not be checked.
    return (
      <p className="text-sm text-muted-foreground">
        Your tasks could not be loaded.
      </p>
    );
  }
  if (read.state !== "ready") return null;
  const tasks = orderTasks({ tasks: read.data.tasks });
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
