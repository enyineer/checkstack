import type { JobSpec } from "@checkstack/backend-api";

/** Poll cadence - the worst-case latency of a Jira issue trigger. */
export const ISSUE_POLL_INTERVAL_SECONDS = 60;

/**
 * Polls Jira for the issues enabled automations watch. A failed tick is simply
 * retried by the next one (the cursor only advances on success), so no
 * queue-level retry.
 *
 * Persisted strings: the queue and consumer group follow the naming
 * convention (`integration-jira-issue-poll`, `...-worker`); the recurring-job
 * key is pinned to its historic `-tick` suffix. Pinned by
 * `scripts/persisted-ids.test.ts`.
 */
export const issuePollJob = {
  id: "issue-poll",
  label: "Look for changed Jira issues",
  intervalSeconds: ISSUE_POLL_INTERVAL_SECONDS,
  names: { jobId: "integration-jira-issue-poll-tick" },
} satisfies JobSpec;
