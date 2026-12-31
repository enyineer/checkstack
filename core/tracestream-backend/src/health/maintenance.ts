/**
 * The `tracestream-maintenance` recurring jobs: tail-sampling DECISION and
 * silence detection (minutely), op-bucket rollup + hot span sweep (hourly), and
 * full retention cleanup (daily). Their persisted names live in `../jobs.ts`.
 */

import type { JobDefinition } from "@checkstack/backend-api";
import type { Storage } from "../storage";
import type { ImportantEventRecorder } from "../events/recorder";
import {
  cleanupMaintenanceJob,
  decisionMaintenanceJob,
  hotsweepMaintenanceJob,
  rollupMaintenanceJob,
  silenceMaintenanceJob,
} from "../jobs";
import { runDecisionPass } from "./decision-job";
import { runRollupPass, runHotSweepPass, runCleanupPass } from "./retention";
import { runSilenceDetection } from "./silence";

/**
 * The tracestream maintenance jobs, for `env.registerJob`. All state lives in
 * the DB, so whichever pod claims a job can run it.
 */
export function createMaintenanceJobs({
  storage,
  recorder,
}: {
  storage: Storage;
  recorder: ImportantEventRecorder;
}): JobDefinition[] {
  return [
    {
      ...decisionMaintenanceJob,
      run: ({ logger }) => runDecisionPass({ storage, logger }),
    },
    {
      ...silenceMaintenanceJob,
      run: ({ logger }) => runSilenceDetection({ storage, recorder, logger }),
    },
    {
      ...rollupMaintenanceJob,
      run: ({ logger }) => runRollupPass({ storage, logger }),
    },
    {
      ...hotsweepMaintenanceJob,
      run: ({ logger }) => runHotSweepPass({ storage, logger }),
    },
    {
      ...cleanupMaintenanceJob,
      run: ({ logger }) => runCleanupPass({ storage, logger }),
    },
  ];
}
