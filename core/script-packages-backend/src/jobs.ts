import type { JobSpec } from "@checkstack/backend-api";

/**
 * Daily blob GC: prunes unreferenced, past-grace blobs from the active and
 * recorded backends so Postgres/S3 storage is reclaimed. The 24h grace window
 * makes a once-a-day cadence safe. Persisted strings: queue and consumer group
 * follow the naming convention; the recurring-job key is pinned to its
 * historic `-daily` suffix. Pinned by `scripts/persisted-ids.test.ts`.
 */
export const blobGcJob = {
  id: "blob-gc",
  label: "Delete unused script packages",
  intervalSeconds: 24 * 60 * 60,
  names: { jobId: "script-packages-blob-gc-daily" },
} satisfies JobSpec;

/**
 * Daily vulnerability audit: `bun audit` against the installed tree, persists
 * advisories and notifies `script-packages.manage` holders about new or
 * escalated ones. Persisted strings as for {@link blobGcJob}.
 */
export const auditJob = {
  id: "audit",
  label: "Check script packages for security issues",
  intervalSeconds: 24 * 60 * 60,
  names: { jobId: "script-packages-audit-daily" },
} satisfies JobSpec;
