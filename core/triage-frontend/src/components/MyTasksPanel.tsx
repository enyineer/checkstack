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
  taskKindText,
} from "../logic/group.logic";

/** At most this many tasks show; the rest are counted. */
const MAX_TASKS = 4;

const CHIP_CLASSES =
  "inline-flex max-w-full min-w-0 items-center gap-1.5 rounded-md border border-border bg-card px-2.5 py-1 text-sm text-foreground";

const TaskChipBody: React.FC<{ task: TriageTask; now: Date }> = ({ task, now }) => (
  <>
    <span className="shrink-0 text-xs text-muted-foreground">
      {taskKindText({ task, now })}
    </span>
    <span className="truncate font-medium">{task.title}</span>
  </>
);

/**
 * "For you" (D): your follow-ups (systems you acknowledged or snoozed),
 * upcoming maintenance, your on-call systems, incidents waiting for an update
 * and failed automation runs, in the Home scope, as compact chips on ONE
 * wrapping line. Hidden when there is nothing to do; a failed read says so
 * (it is not "nothing to do"), and a caller who may not read tasks sees
 * nothing.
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
      <p className="text-sm text-muted-foreground" role="status">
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
    <section
      aria-label="For you"
      className="flex flex-wrap items-center gap-x-2 gap-y-1.5"
    >
      <h2 className="text-sm font-semibold text-muted-foreground">For you</h2>
      <ul className="flex min-w-0 flex-wrap items-center gap-1.5">
        {shown.map((task) => (
          <li key={task.id} className="flex min-w-0 max-w-full">
            {task.href ? (
              <Link
                to={task.href}
                title={taskActionText({ kind: task.kind })}
                className={`${CHIP_CLASSES} hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring`}
              >
                <TaskChipBody task={task} now={now} />
              </Link>
            ) : (
              <span className={CHIP_CLASSES}>
                <TaskChipBody task={task} now={now} />
              </span>
            )}
          </li>
        ))}
      </ul>
      {hidden > 0 && (
        <span className="text-xs text-muted-foreground">
          +{hidden} more {hidden === 1 ? "task" : "tasks"}
        </span>
      )}
    </section>
  );
};
