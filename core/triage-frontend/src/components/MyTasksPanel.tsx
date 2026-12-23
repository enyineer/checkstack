import { loadErrorText } from "@checkstack/common";
import React, { useState } from "react";
import { usePluginClient } from "@checkstack/frontend-api";
import { TriageApi, type TriageScope } from "@checkstack/triage-common";
import {
  SectionCard,
  SectionCardAction,
  SectionCardList,
  SectionCardMessage,
  SectionCardRow,
} from "@checkstack/ui";
import {
  orderTasks,
  taskActionText,
  taskKindText,
} from "../logic/group.logic";

/** At most this many tasks show; the rest are counted. */
const MAX_TASKS = 4;

/**
 * "For you" (D): your follow-ups (systems you acknowledged or snoozed),
 * upcoming maintenance, your on-call systems, incidents waiting for an update
 * and failed automation runs, in the Home scope, as rows of one frame.
 * Hidden when there is nothing to do; a failed read says so (it is not
 * "nothing to do"), and a caller who may not read tasks sees nothing.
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
  const [showAll, setShowAll] = useState(false);
  const read = client.getMyTasks.useGatedQuery(
    { scope, environmentId },
    {
      staleTime: 60_000,
      keepPrevious: true,
    },
  );
  if (read.state === "error") {
    // Not "nothing to do": the list could not be checked.
    return (
      <SectionCard title="For you">
        <SectionCardMessage kind="error">
          {loadErrorText({ thing: "your tasks" })}
        </SectionCardMessage>
      </SectionCard>
    );
  }
  if (read.state !== "ready") return null;
  const tasks = orderTasks({ tasks: read.data.tasks });
  if (tasks.length === 0) return null;
  const shown = showAll ? tasks : tasks.slice(0, MAX_TASKS);
  const hidden = tasks.length - shown.length;
  return (
    <SectionCard title="For you">
      <SectionCardList>
        {shown.map((task) => (
          <SectionCardRow
            key={task.id}
            to={task.href ?? undefined}
            ariaLabel={
              task.href ? `${task.title}: ${taskActionText({ task })}` : undefined
            }
            title={task.title}
            trailing={taskKindText({ task, now })}
          />
        ))}
      </SectionCardList>
      {(hidden > 0 || showAll) && tasks.length > MAX_TASKS && (
        <SectionCardMessage
          action={
            <SectionCardAction onClick={() => setShowAll(!showAll)}>
              {showAll ? "Show fewer" : `Show ${hidden} more`}
            </SectionCardAction>
          }
        >
          {showAll
            ? `Showing all ${tasks.length}`
            : `${hidden} more`}
        </SectionCardMessage>
      )}
    </SectionCard>
  );
};
