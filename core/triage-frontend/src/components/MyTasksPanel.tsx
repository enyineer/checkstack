import React from "react";
import { Link } from "react-router";
import { usePluginClient } from "@checkstack/frontend-api";
import { TriageApi, type TriageTask } from "@checkstack/triage-common";
import { taskKindText } from "../logic/group.logic";

/** At most this many tasks show; the rest are counted. */
const MAX_TASKS = 6;

const TaskBody: React.FC<{ task: TriageTask; now: Date }> = ({ task, now }) => (
  <>
    <span className="text-xs text-muted-foreground">
      {taskKindText({ task, now })}
    </span>
    <span className="font-semibold">{task.title}</span>
    {task.detail && (
      <span className="text-sm text-muted-foreground">{task.detail}</span>
    )}
  </>
);

const TASK_CELL_CLASSES =
  "flex min-w-0 flex-col bg-card px-3.5 py-2.5 text-foreground";

/**
 * "Your tasks" (PLAN.md M10, lean): maintenance starting soon, incidents
 * waiting for an update and failed automation runs. Renders nothing when
 * there is nothing to do, so it never competes with the issues.
 */
export const MyTasksPanel: React.FC<{ now: Date }> = ({ now }) => {
  const client = usePluginClient(TriageApi);
  const { data } = client.getMyTasks.useQuery({}, { staleTime: 60_000 });
  const tasks = data?.tasks ?? [];
  if (tasks.length === 0) return null;
  const shown = tasks.slice(0, MAX_TASKS);
  const hidden = tasks.length - shown.length;
  return (
    <section aria-label="Your tasks" className="space-y-1.5">
      <ul className="grid grid-cols-1 gap-px overflow-hidden rounded-md border border-border bg-border sm:grid-cols-2 lg:grid-cols-3">
        {shown.map((task) => (
          <li key={task.id} className="flex">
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
      {hidden > 0 && (
        <p className="text-xs text-muted-foreground">
          {hidden} more {hidden === 1 ? "task" : "tasks"}
        </p>
      )}
    </section>
  );
};
