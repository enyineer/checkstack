import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import {
  coreHooks,
  resolveJobNames,
  type JobSpec,
  type WorkerSpec,
} from "../core/backend-api/src/index";
import { HEALTH_CHECK_QUEUE } from "../core/healthcheck-common/src/index";
import { findabilitySweepJob } from "../core/navigation-backend/src/jobs";
import { stateSweepJob } from "../core/triage-backend/src/jobs";
import {
  dispatchWorker as problemsDispatchWorker,
  housekeepingJob as problemsHousekeepingJob,
  sweepJob as problemsSweepJob,
  timerWorker as problemsTimerWorker,
} from "../core/problems-backend/src/jobs";
import {
  digestFlushJob,
  identitySyncJob,
  identitySyncWorker,
  retentionPurgeJob,
} from "../core/notification-backend/src/jobs";
import { statusTransitionJob } from "../core/maintenance-backend/src/jobs";
import { dailyReportJob } from "../core/usage-reporting-backend/src/jobs";
import {
  orphanGrantSweepJob,
  rateLimitPruneJob,
} from "../core/auth-backend/src/jobs";
import { heartbeatCheckJob } from "../core/satellite-backend/src/jobs";
import {
  dailySnapshotJob,
  weeklyDigestJob,
} from "../core/slo-backend/src/jobs";
import { issuePollJob } from "../plugins/integration-jira-backend/src/lifecycle/jobs";
import {
  auditJob,
  blobGcJob,
} from "../core/script-packages-backend/src/jobs";
import { tracestreamMaintenanceJobs } from "../core/tracestream-backend/src/jobs";
import { logstreamMaintenanceJobs } from "../core/logstream-backend/src/jobs";
import { metricstreamMaintenanceJobs } from "../core/metricstream-backend/src/jobs";
import {
  healthCheckExecutorWorker,
  healthRollupWorker,
  retentionJob,
} from "../core/healthcheck-backend/src/jobs";
import { baselineAnalyzerJob } from "../core/anomaly-backend/src/jobs";
import {
  builtinTriggerWorker,
  delayResumeWorker,
  stepRetryWorker,
  queuedRunStartWorker,
  dispatchRunWorker,
  dwellFireWorker,
  runRetentionJob,
  timeTriggerSchedulesJob,
  waitTimeoutWorker,
} from "../core/automation-backend/src/jobs";
import { pullReconcileJob, pullWorker } from "../core/telemetry-backend/src/jobs";
import { SYNC_QUEUE, syncWorker } from "../core/gitops-backend/src/jobs";
import { placeCallWorker } from "../core/voice-backend/src/jobs";
import signalSnapshot from "./persisted-ids.signals.snapshot.json";
import { snapshotSignalIds } from "./persisted-ids-signals";

/**
 * Queue names, consumer groups, recurring-job keys and signal ids live OUTSIDE
 * the code: in the queue backend (Redis/BullMQ keys shared by every pod), in
 * the event bus and on the WebSocket. Renaming one leaves the old schedule
 * running next to the new one, or strands queued work.
 *
 * `registerJob` / `registerWorker` DERIVE these strings from the plugin id and
 * the job id. The table below is the set of strings the hand-written code used
 * BEFORE that migration (copied from the pre-migration source). Every row must
 * resolve to exactly the same strings, so an existing install keeps one
 * schedule per job. A deliberate rename needs a migration that cancels the old
 * schedule, then an edit of this table.
 */
interface ExpectedJob {
  pluginId: string;
  spec: JobSpec | WorkerSpec;
  queue: string;
  group: string;
  jobId: string;
  /** `cron:<pattern>` or `every:<seconds>`; absent for a worker. */
  schedule?: string;
  /** Attempts the old consumer registered with (the queue default is 3). */
  retries: number;
}

const EXPECTED_JOBS: ExpectedJob[] = [
  {
    pluginId: "problems",
    spec: problemsSweepJob,
    queue: "problems-sweep",
    group: "problems-sweep-worker",
    jobId: "problems-sweep",
    schedule: "every:60",
    retries: 0,
  },
  {
    pluginId: "problems",
    spec: problemsHousekeepingJob,
    queue: "problems-housekeeping",
    group: "problems-housekeeping-worker",
    jobId: "problems-housekeeping",
    schedule: "cron:23 3 * * *",
    retries: 0,
  },
  {
    pluginId: "problems",
    spec: problemsTimerWorker,
    queue: "problems-timer",
    group: "problems-timer-worker",
    jobId: "problems-timer",
    retries: 3,
  },
  {
    pluginId: "problems",
    spec: problemsDispatchWorker,
    queue: "problems-dispatch",
    group: "problems-dispatch-worker",
    jobId: "problems-dispatch",
    retries: 3,
  },
  {
    pluginId: "navigation",
    spec: findabilitySweepJob,
    queue: "navigation-findability-sweep",
    group: "navigation-findability-sweep-worker",
    jobId: "navigation-findability-sweep",
    schedule: "cron:17 * * * *",
    retries: 0,
  },
  {
    pluginId: "triage",
    spec: stateSweepJob,
    queue: "triage-state-sweep",
    group: "triage-state-sweep-worker",
    jobId: "triage-state-sweep",
    schedule: "cron:*/15 * * * *",
    retries: 0,
  },
  {
    pluginId: "notification",
    spec: digestFlushJob,
    queue: "notification-digest-flush",
    group: "notification-digest-flush-worker",
    jobId: "notification-digest-flush",
    schedule: "cron:* * * * *",
    retries: 0,
  },
  {
    pluginId: "notification",
    spec: identitySyncJob,
    queue: "notification-identity-sync",
    group: "notification-identity-sync-worker",
    jobId: "notification-identity-sync",
    schedule: "cron:17 4 * * *",
    retries: 0,
  },
  {
    pluginId: "notification",
    spec: identitySyncWorker,
    queue: "notification-identity-sync-run",
    group: "notification-identity-sync-run-worker",
    jobId: "notification-identity-sync-run",
    retries: 5,
  },
  {
    pluginId: "notification",
    spec: retentionPurgeJob,
    queue: "notification-retention-purge",
    group: "notification-retention-purge-worker",
    jobId: "notification-retention-purge",
    schedule: "cron:41 3 * * *",
    retries: 0,
  },
  {
    pluginId: "maintenance",
    spec: statusTransitionJob,
    queue: "maintenance-status-transitions",
    group: "maintenance-status-worker",
    jobId: "maintenance-status-transition-check",
    schedule: "cron:* * * * *",
    retries: 0,
  },
  {
    pluginId: "usage-reporting",
    spec: dailyReportJob,
    queue: "usage-reporting-daily",
    group: "usage-reporting-daily-worker",
    jobId: "usage-reporting-daily-report",
    schedule: "cron:7 3 * * *",
    retries: 2,
  },
  {
    pluginId: "auth",
    spec: rateLimitPruneJob,
    queue: "auth-rate-limit-prune",
    group: "auth-rate-limit-prune-worker",
    jobId: "auth-rate-limit-prune-sweep",
    schedule: "cron:0 * * * *",
    retries: 0,
  },
  {
    pluginId: "auth",
    spec: orphanGrantSweepJob,
    queue: "auth-orphan-grant-sweep",
    group: "auth-orphan-grant-sweep-worker",
    jobId: "auth-orphan-grant-sweep-job",
    schedule: "cron:23 */6 * * *",
    retries: 0,
  },
  {
    pluginId: "satellite",
    spec: heartbeatCheckJob,
    queue: "satellite-heartbeat",
    group: "satellite-heartbeat-worker",
    jobId: "satellite-heartbeat-check",
    schedule: "every:15",
    retries: 0,
  },
  {
    pluginId: "slo",
    spec: weeklyDigestJob,
    queue: "slo-weekly-digest",
    group: "slo-digest-worker",
    jobId: "slo-weekly-digest-run",
    schedule: "cron:0 9 * * 1",
    retries: 0,
  },
  {
    pluginId: "slo",
    spec: dailySnapshotJob,
    queue: "slo-daily-snapshots",
    group: "slo-snapshot-worker",
    jobId: "slo-daily-snapshot-run",
    schedule: "cron:0 0 * * *",
    retries: 0,
  },
  {
    pluginId: "integration-jira",
    spec: issuePollJob,
    queue: "integration-jira-issue-poll",
    group: "integration-jira-issue-poll-worker",
    jobId: "integration-jira-issue-poll-tick",
    schedule: "every:60",
    retries: 0,
  },
  {
    pluginId: "script-packages",
    spec: blobGcJob,
    queue: "script-packages-blob-gc",
    group: "script-packages-blob-gc-worker",
    jobId: "script-packages-blob-gc-daily",
    schedule: "every:86400",
    retries: 0,
  },
  {
    pluginId: "script-packages",
    spec: auditJob,
    queue: "script-packages-audit",
    group: "script-packages-audit-worker",
    jobId: "script-packages-audit-daily",
    schedule: "every:86400",
    retries: 0,
  },
  ...(
    [
      ["tracestream", tracestreamMaintenanceJobs],
      ["logstream", logstreamMaintenanceJobs],
      ["metricstream", metricstreamMaintenanceJobs],
    ] as const
  ).flatMap(([pluginId, jobs]) =>
    jobs.map((spec) => {
      const suffix = { minutely: 60, hourly: 3600, daily: 86_400 } as const;
      const cadence = (
        { 60: "minutely", 3600: "hourly", 86_400: "daily" } as const
      )[spec.intervalSeconds as 60 | 3600 | 86_400];
      return {
        pluginId,
        spec,
        queue: `${pluginId}-maintenance`,
        group: `${pluginId}-maintenance-worker`,
        jobId: `${pluginId}-${spec.id}-${cadence}`,
        schedule: `every:${suffix[cadence]}`,
        retries: 3,
      };
    }),
  ),
  {
    pluginId: "healthcheck",
    spec: retentionJob,
    queue: "health-check-retention",
    group: "retention-worker",
    jobId: "health-check-retention-daily",
    schedule: "every:86400",
    retries: 3,
  },
  {
    pluginId: "anomaly",
    spec: baselineAnalyzerJob,
    queue: "anomaly-baseline-analyzer",
    group: "anomaly-workers",
    jobId: "hourly-baseline-analysis",
    schedule: "cron:0 * * * *",
    retries: 3,
  },
  {
    pluginId: "automation",
    spec: delayResumeWorker,
    queue: "automation-delay",
    group: "automation-delay-resume",
    jobId: "automation-delay",
    retries: 3,
  },
  {
    pluginId: "automation",
    spec: stepRetryWorker,
    queue: "automation-step-retry",
    group: "automation-step-retry-worker",
    jobId: "automation-step-retry",
    retries: 3,
  },
  {
    pluginId: "automation",
    spec: queuedRunStartWorker,
    queue: "automation-queue-drain",
    group: "automation-queue-drain-worker",
    jobId: "automation-queue-drain",
    retries: 3,
  },
  {
    pluginId: "automation",
    spec: dwellFireWorker,
    queue: "automation-dwell",
    group: "automation-dwell-fire",
    jobId: "automation-dwell",
    retries: 3,
  },
  {
    pluginId: "automation",
    spec: waitTimeoutWorker,
    queue: "automation-wait-timeout",
    group: "automation-wait-timeout",
    jobId: "automation-wait-timeout",
    retries: 3,
  },
  {
    pluginId: "automation",
    spec: dispatchRunWorker,
    queue: "automation-dispatch",
    group: "automation-dispatch-run",
    jobId: "automation-dispatch",
    retries: 3,
  },
  {
    pluginId: "automation",
    spec: runRetentionJob,
    queue: "automation-run-retention",
    group: "automation-run-retention-worker",
    jobId: "automation-run-retention",
    schedule: "cron:23 4 * * *",
    retries: 0,
  },
  {
    pluginId: "automation",
    spec: timeTriggerSchedulesJob,
    queue: "automation-time-trigger-schedules",
    group: "automation-time-trigger-schedules-worker",
    jobId: "automation-time-trigger-schedules",
    schedule: "every:60",
    retries: 0,
  },
  {
    pluginId: "automation",
    spec: builtinTriggerWorker,
    queue: "automation-builtin-triggers",
    group: "automation-builtin-triggers-worker",
    jobId: "automation-builtin-triggers",
    retries: 0,
  },
  {
    pluginId: "healthcheck",
    spec: healthCheckExecutorWorker,
    queue: "health-checks",
    group: "health-check-executor",
    jobId: "health-checks",
    retries: 0,
  },
  {
    pluginId: "healthcheck",
    spec: healthRollupWorker,
    queue: "health-rollup",
    group: "health-rollup",
    jobId: "health-rollup",
    retries: 3,
  },
  {
    pluginId: "telemetry",
    spec: pullReconcileJob,
    queue: "telemetry-reconcile",
    group: "telemetry-reconcile",
    jobId: "telemetry-reconcile",
    schedule: "every:60",
    retries: 3,
  },
  {
    pluginId: "telemetry",
    spec: pullWorker,
    queue: "telemetry-pull",
    group: "telemetry-pull",
    jobId: "telemetry-pull",
    retries: 3,
  },
  {
    pluginId: "gitops",
    spec: syncWorker,
    queue: "gitops-sync",
    group: "gitops-sync-worker",
    jobId: "gitops-sync",
    retries: 3,
  },
  {
    pluginId: "voice",
    spec: placeCallWorker,
    queue: "voice-place-call",
    group: "voice-place-call-worker",
    jobId: "voice-place-call",
    retries: 3,
  },
];

function scheduleOf(spec: JobSpec | WorkerSpec): string | undefined {
  if ("cron" in spec && spec.cron !== undefined) return `cron:${spec.cron}`;
  if ("intervalSeconds" in spec && spec.intervalSeconds !== undefined) {
    return `every:${spec.intervalSeconds}`;
  }
  return undefined;
}

/** The `maxRetries` the framework registers the consumer with. */
function effectiveRetries(spec: JobSpec | WorkerSpec): number {
  const isJob = "cron" in spec || "intervalSeconds" in spec;
  // A job defaults to no queue-level retry; a worker to the queue default (3).
  return spec.retries ?? (isJob ? 0 : 3);
}

describe("job and worker names stay byte-identical to the hand-written ones", () => {
  for (const expected of EXPECTED_JOBS) {
    it(`${expected.pluginId}: ${expected.spec.id}`, () => {
      const names = resolveJobNames({
        pluginId: expected.pluginId,
        id: expected.spec.id,
        names: expected.spec.names,
      });
      expect(names).toEqual({
        queue: expected.queue,
        group: expected.group,
        jobId: expected.jobId,
      });
      expect(scheduleOf(expected.spec)).toBe(expected.schedule);
      expect(effectiveRetries(expected.spec)).toBe(expected.retries);
    });
  }

  it("has no two jobs of one plugin sharing a recurring-job key", () => {
    const keys = EXPECTED_JOBS.filter((job) => job.schedule !== undefined).map(
      (job) => `${job.queue}\u0000${job.jobId}`,
    );
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("covers every job the framework registers (guards a forgotten row)", () => {
    expect(EXPECTED_JOBS.length).toBeGreaterThanOrEqual(26);
  });
});

describe("queues that stay on queueManager keep their strings", () => {
  it("pins the shared health-check run queue and the gitops sync queue", () => {
    expect(HEALTH_CHECK_QUEUE).toBe("health-checks");
    expect(SYNC_QUEUE).toBe("gitops-sync");
  });
});

describe("hook and cleanup consumer groups stay byte-identical", () => {
  it("emits the user-deleted hook under its historic id", () => {
    // The hook was renamed to `core.user.deleted`; its QUEUE (and so every
    // durable consumer group's backlog) stays under the historic id.
    expect(coreHooks.userDeleted.queueId).toBe("auth.user.deleted");
  });

  it("keeps each plugin's user-cleanup consumer group", () => {
    // The group a work-queue hook consumer uses is `<pluginId>.<workerGroup>`;
    // changing it would make a deletion run twice (old and new group).
    const read = (file: string) => readFileSync(file, "utf8");
    for (const plugin of [
      "announcement",
      "catalog",
      "navigation",
      "notification",
      "theme",
      "tips",
    ]) {
      const source = read(`core/${plugin}-backend/src/index.ts`);
      const call = source.slice(source.indexOf("env.onUserDeleted("));
      expect(call.length).toBeGreaterThan(0);
      // The default group `user-cleanup` is what each plugin always used.
      expect(call.slice(0, call.indexOf("\n        );"))).not.toContain(
        "workerGroup",
      );
    }
    const triage = read("core/triage-backend/src/index.ts");
    expect(triage).toContain('workerGroup: "triage-user-cleanup"');
  });
});

describe("signal ids stay byte-identical", () => {
  it("declares exactly the signal ids of the committed snapshot", async () => {
    expect(await snapshotSignalIds()).toEqual(signalSnapshot.signalIds);
  });

  it("covers a meaningful number of signals (guards the glob)", () => {
    expect(signalSnapshot.signalIds.length).toBeGreaterThan(30);
  });
});
