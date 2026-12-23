/**
 * The readable names of jobs.
 *
 * A name lives in the code that registers the job, not in the queue: a job that
 * was queued by an older release has none, and a renamed job must show its new
 * name at once. So a name is looked up by the persisted strings of the job when
 * somebody reads the list, and nothing about it is stored.
 */
export interface JobLabel {
  /** The queue the job runs on. */
  queue: string;
  /** The consumer group that runs it. Absent: every group of the queue. */
  consumerGroup?: string;
  /** The recurring-job key, for a scheduled job. */
  scheduleId?: string;
  /** What the job does, in plain words: "Delete unused files". */
  label: string;
}

/** The persisted strings a listed job carries. */
export interface JobIdentity {
  queue: string | undefined;
  consumerGroup?: string;
  scheduleId?: string;
}

const PART = "\u0000";

const words = (text: string): string => text.replaceAll(/[-_:.]+/g, " ").trim();

/**
 * Words for a queue nobody named, such as one left behind by an uninstalled
 * plugin: "oncall-page-step" becomes "Oncall page step".
 */
export function humanizeQueueName({ queue }: { queue: string | undefined }): string {
  const text = words(queue ?? "");
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : "Unknown job";
}

/** The names of every job this process registered. */
export class JobLabels {
  private readonly byKey = new Map<string, JobLabel>();

  /** Adds names. The same job registered again (a plugin upgrade) replaces its name. */
  add(labels: readonly JobLabel[]): void {
    for (const entry of labels) {
      this.byKey.set(
        [entry.queue, entry.consumerGroup ?? "", entry.scheduleId ?? ""].join(PART),
        entry,
      );
    }
  }

  /**
   * The name of a listed job. Looks for its schedule first (several scheduled
   * jobs can share a queue), then for its consumer, then for the only name on
   * the queue. A job nobody registered gets its queue's name in words, never an
   * empty text or a raw id.
   */
  labelOf({ queue, consumerGroup, scheduleId }: JobIdentity): string {
    const onQueue = [...this.byKey.values()].filter((entry) => entry.queue === queue);
    const only = (entries: readonly JobLabel[]): string | undefined => {
      const labels = new Set(entries.map((entry) => entry.label));
      return labels.size === 1 ? [...labels][0] : undefined;
    };
    const ofGroup = onQueue.filter((entry) => entry.consumerGroup === consumerGroup);
    return (
      (scheduleId === undefined
        ? undefined
        : only(onQueue.filter((entry) => entry.scheduleId === scheduleId))) ??
      (consumerGroup === undefined ? undefined : only(ofGroup)) ??
      only(onQueue) ??
      humanizeQueueName({ queue })
    );
  }
}
