import type { JobSpec } from "@checkstack/backend-api";

/**
 * Prune expired better-auth rate-limit rows hourly, so the shared
 * `better_auth_rate_limit` table does not grow unbounded (the limiter's upsert
 * never deletes). The DELETE is idempotent; the next tick is the retry.
 *
 * Persisted strings are pinned: they predate the naming convention. Pinned by
 * `scripts/persisted-ids.test.ts`.
 */
export const rateLimitPruneJob = {
  id: "rate-limit-prune",
  label: "Delete old sign-in limits",
  cron: "0 * * * *",
  names: {
    queue: "auth-rate-limit-prune",
    group: "auth-rate-limit-prune-worker",
    jobId: "auth-rate-limit-prune-sweep",
  },
} satisfies JobSpec;

/**
 * Orphan grant sweep: removes team grants on objects their owning plugin says
 * no longer exist (see `orphan-grants.ts`), every six hours, on one pod at a
 * time (advisory lock), so a delete that bypassed the RPC (a cascade, a GitOps
 * reconcile) never leaves grants behind for long.
 *
 * Persisted strings are pinned, like {@link rateLimitPruneJob}.
 */
export const orphanGrantSweepJob = {
  id: "orphan-grant-sweep",
  label: "Remove team access to deleted things",
  cron: "23 */6 * * *",
  names: {
    queue: "auth-orphan-grant-sweep",
    group: "auth-orphan-grant-sweep-worker",
    jobId: "auth-orphan-grant-sweep-job",
  },
} satisfies JobSpec;
