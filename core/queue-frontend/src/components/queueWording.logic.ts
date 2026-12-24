import { countLabel, type StatusKind } from "@checkstack/common";
import type { JobStateDto, LagSeverity, QueueCapabilitiesDto } from "@checkstack/queue-common";

/** Shown instead of the name of a queue whose plugin is gone. */
export const MISSING_QUEUE = "a queue that is not installed";

/** The one box above the queue page, or `undefined` when nothing needs saying. */
export interface QueueNotice {
  tone: "warning" | "danger";
  title: string;
  description: string;
  /** The technical reason, shown on request. */
  details?: string;
}

/**
 * The one box of the queue section. A missing queue outranks everything; else
 * it says that every server has its own queue. It reads the DECLARED
 * capabilities and never the id, so it holds for any queue plugin.
 */
export function queueNotice({
  capabilities,
  unavailableReason,
}: {
  capabilities: QueueCapabilitiesDto | undefined;
  unavailableReason: string | undefined;
}): QueueNotice | undefined {
  if (unavailableReason !== undefined) {
    return {
      tone: "danger",
      title: "The queue is not working",
      description:
        "No checks, alerts or automations run. Install the plugin of the chosen queue again, or choose another queue below.",
      details: unavailableReason,
    };
  }
  if (!capabilities || capabilities.distributed) return undefined;
  const restart = capabilities.persistent
    ? ""
    : "Waiting jobs are lost when the server restarts. ";
  return {
    tone: "warning",
    title: "Each server has its own queue",
    description: `${restart}If you run several servers, the numbers on this page come from only one of them. Choose a queue that all servers share, such as Redis.`,
  };
}

const waiting = (count: number): string =>
  count === 0 ? "no jobs waiting" : `${countLabel({ count, singular: "job" })} waiting`;

/** The state of the queue in one line: "Working, 12 jobs waiting". */
export function queueState({
  pending,
  severity,
}: {
  pending: number;
  severity: LagSeverity;
}): { status: StatusKind; text: string } {
  if (severity === "critical") return { status: "down", text: `Far behind, ${waiting(pending)}` };
  if (severity === "warning") return { status: "degraded", text: `Running late, ${waiting(pending)}` };
  return { status: "up", text: `Working, ${waiting(pending)}` };
}

/** "1,204 jobs waiting": the text of Home's chip. */
export function waitingJobsChipText({ pending }: { pending: number }): string {
  return `${countLabel({ count: pending, singular: "job" })} waiting`;
}

/** What a job list calls its state. */
export const JOB_STATE_LABEL: Record<JobStateDto, string> = {
  scheduled: "Scheduled",
  pending: "Waiting",
  waiting: "Waiting",
  delayed: "Later",
  active: "Running",
  completed: "Finished",
  failed: "Failed",
};

/** The part of a queue option the sentence below depends on. */
interface SwitchSide {
  id: string;
  label: string;
  capabilities: Pick<QueueCapabilitiesDto, "persistent">;
}

/**
 * What saving does to the waiting jobs, in one sentence, plus what is different
 * from then on. `loses` marks the cases in which jobs can get lost.
 */
export function queueSwitchNote({
  from,
  to,
}: {
  /** The queue in use; `undefined` when its plugin is gone or did not start. */
  from: SwitchSide | undefined;
  to: SwitchSide;
}): { text: string; loses: boolean } {
  if (from === undefined) {
    return {
      text: `When you save, new jobs go to ${to.label}. Jobs that still wait in the old queue cannot be moved, because that queue is not working.`,
      loses: true,
    };
  }
  const moved =
    "When you save, waiting and scheduled jobs move to the new queue. The lists of finished and failed jobs start empty.";
  if (from.id === to.id) {
    return {
      text: "When you save, waiting and scheduled jobs are kept. They move along if you point to another server.",
      loses: false,
    };
  }
  return to.capabilities.persistent || !from.capabilities.persistent
    ? { text: moved, loses: false }
    : {
        text: `${moved} From then on, waiting jobs are lost when the server restarts.`,
        loses: true,
      };
}
