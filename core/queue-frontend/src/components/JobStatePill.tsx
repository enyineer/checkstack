import type { JobStateDto } from "@checkstack/queue-common";
import { StatusBadge } from "@checkstack/ui";
import { JOB_STATE_LABEL } from "./queueWording.logic";

/**
 * A job's state in the job list. Waiting or planned is neither good nor bad, so
 * it stays a neutral word instead of an own color.
 */
export const JobStatePill = ({ state }: { state: JobStateDto }) => (
  <StatusBadge size="sm" status="neutral" label={JOB_STATE_LABEL[state]} />
);
