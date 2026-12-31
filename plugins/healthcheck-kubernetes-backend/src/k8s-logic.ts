import { z } from "zod";
import type {
  KubernetesResponse,
  KubernetesTransportClient,
} from "./transport-client";

/**
 * Pure interpretation of Kubernetes API objects. Everything here reads what
 * the API server said; nothing decides health, that is the user's rules.
 */

// ---------------------------------------------------------------------------
// Names (path safety)
// ---------------------------------------------------------------------------

/** A DNS-1123 name: the only shape a namespace or object name can take. */
export const k8sNameSchema = z
  .string()
  .trim()
  .min(1)
  .max(253)
  .regex(/^[a-z0-9]([-a-z0-9.]*[a-z0-9])?$/, "must be a lowercase DNS-1123 name");

/** Reject a rendered name that could escape the API path. */
export function checkName({
  value,
  label,
}: {
  value: string;
  label: string;
}): { ok: true; name: string } | { ok: false; error: string } {
  const parsed = k8sNameSchema.safeParse(value);
  return parsed.success
    ? { ok: true, name: parsed.data }
    : {
        ok: false,
        error: `${label} ${JSON.stringify(value)} is not a valid Kubernetes name (lowercase letters, digits, "-" and ".")`,
      };
}

// ---------------------------------------------------------------------------
// Workloads
// ---------------------------------------------------------------------------

export type WorkloadKind = "Deployment" | "StatefulSet" | "DaemonSet";

export const WORKLOAD_RESOURCE: Record<WorkloadKind, string> = {
  Deployment: "deployments",
  StatefulSet: "statefulsets",
  DaemonSet: "daemonsets",
};

const conditionSchema = z.object({
  type: z.string(),
  status: z.string(),
  reason: z.string().optional(),
});

const workloadSchema = z.object({
  metadata: z.object({ generation: z.number().optional() }).optional(),
  spec: z
    .object({
      replicas: z.number().optional(),
      paused: z.boolean().optional(),
    })
    .optional(),
  status: z
    .object({
      observedGeneration: z.number().optional(),
      replicas: z.number().optional(),
      updatedReplicas: z.number().optional(),
      readyReplicas: z.number().optional(),
      availableReplicas: z.number().optional(),
      conditions: z.array(conditionSchema).optional(),
      // DaemonSet
      desiredNumberScheduled: z.number().optional(),
      numberReady: z.number().optional(),
      numberAvailable: z.number().optional(),
      updatedNumberScheduled: z.number().optional(),
    })
    .optional(),
});

export type RolloutStatus =
  | "complete"
  | "progressing"
  | "stalled"
  | "paused"
  | "missing";

export interface WorkloadSummary {
  found: boolean;
  desiredReplicas: number;
  readyReplicas: number;
  availableReplicas: number;
  updatedReplicas: number;
  rolloutComplete: boolean;
  rolloutStatus: RolloutStatus;
}

export const MISSING_WORKLOAD: WorkloadSummary = {
  found: false,
  desiredReplicas: 0,
  readyReplicas: 0,
  availableReplicas: 0,
  updatedReplicas: 0,
  rolloutComplete: false,
  rolloutStatus: "missing",
};

/**
 * Mirror `kubectl rollout status`: a rollout is complete when the controller
 * has seen the latest spec and every replica is updated, ready and available.
 * `stalled` is a Deployment that exceeded its progress deadline.
 */
export function summarizeWorkload({
  kind,
  body,
}: {
  kind: WorkloadKind;
  body: unknown;
}): WorkloadSummary {
  const parsed = workloadSchema.safeParse(body);
  if (!parsed.success) return MISSING_WORKLOAD;
  const { metadata, spec, status } = parsed.data;
  const generationSeen =
    (status?.observedGeneration ?? 0) >= (metadata?.generation ?? 0);

  let desired: number;
  let ready: number;
  let available: number;
  let updated: number;
  if (kind === "DaemonSet") {
    desired = status?.desiredNumberScheduled ?? 0;
    ready = status?.numberReady ?? 0;
    available = status?.numberAvailable ?? 0;
    updated = status?.updatedNumberScheduled ?? 0;
  } else {
    desired = spec?.replicas ?? 1;
    ready = status?.readyReplicas ?? 0;
    available = status?.availableReplicas ?? 0;
    updated = status?.updatedReplicas ?? 0;
  }

  const stalled = (status?.conditions ?? []).some(
    (condition) =>
      condition.type === "Progressing" &&
      condition.reason === "ProgressDeadlineExceeded",
  );
  const paused = kind === "Deployment" && spec?.paused === true;
  const replicaCount = status?.replicas ?? 0;
  const complete =
    generationSeen &&
    updated >= desired &&
    ready >= desired &&
    // StatefulSets report availability only with minReadySeconds in use.
    (kind === "StatefulSet" || available >= desired) &&
    // Old replicas still terminating mean the rollout is not done.
    (kind === "DaemonSet" || replicaCount <= desired);

  const rolloutStatus: RolloutStatus = paused
    ? "paused"
    : stalled
      ? "stalled"
      : complete
        ? "complete"
        : "progressing";

  return {
    found: true,
    desiredReplicas: desired,
    readyReplicas: ready,
    availableReplicas: kind === "StatefulSet" ? Math.max(available, ready) : available,
    updatedReplicas: updated,
    rolloutComplete: rolloutStatus === "complete",
    rolloutStatus,
  };
}

// ---------------------------------------------------------------------------
// Pods
// ---------------------------------------------------------------------------

const containerStatusSchema = z.object({
  restartCount: z.number().optional(),
  state: z
    .object({ waiting: z.object({ reason: z.string().optional() }).optional() })
    .optional(),
  lastState: z
    .object({
      terminated: z
        .object({
          reason: z.string().optional(),
          finishedAt: z.string().optional(),
        })
        .optional(),
    })
    .optional(),
});

const podListSchema = z.object({
  items: z
    .array(
      z.object({
        metadata: z.object({ name: z.string() }),
        status: z
          .object({
            phase: z.string().optional(),
            conditions: z.array(conditionSchema).optional(),
            containerStatuses: z.array(containerStatusSchema).optional(),
          })
          .optional(),
      }),
    )
    .default([]),
});

export interface PodsSummary {
  podCount: number;
  readyCount: number;
  notReadyCount: number;
  notReadyPods: string[];
  pendingCount: number;
  failedCount: number;
  totalRestarts: number;
  maxRestarts: number;
  recentRestarts: number;
  crashLoopingCount: number;
  oomKilledRecentCount: number;
}

/** At most this many names are listed; the counts stay exact. */
const MAX_LISTED_NAMES = 25;

export function summarizePods({
  body,
  now = Date.now(),
  restartWindowMinutes,
}: {
  body: unknown;
  now?: number;
  restartWindowMinutes: number;
}): PodsSummary {
  const pods = podListSchema.safeParse(body).data?.items ?? [];
  const cutoff = now - restartWindowMinutes * 60_000;
  const summary: PodsSummary = {
    podCount: 0,
    readyCount: 0,
    notReadyCount: 0,
    notReadyPods: [],
    pendingCount: 0,
    failedCount: 0,
    totalRestarts: 0,
    maxRestarts: 0,
    recentRestarts: 0,
    crashLoopingCount: 0,
    oomKilledRecentCount: 0,
  };
  for (const pod of pods) {
    const phase = pod.status?.phase ?? "Unknown";
    // A finished pod (a completed Job's) is neither ready nor broken.
    if (phase === "Succeeded") continue;
    summary.podCount += 1;
    if (phase === "Pending") summary.pendingCount += 1;
    if (phase === "Failed") summary.failedCount += 1;

    const ready = (pod.status?.conditions ?? []).some(
      (condition) => condition.type === "Ready" && condition.status === "True",
    );
    if (ready) summary.readyCount += 1;
    else {
      summary.notReadyCount += 1;
      if (summary.notReadyPods.length < MAX_LISTED_NAMES) {
        summary.notReadyPods.push(pod.metadata.name);
      }
    }

    let podRestarts = 0;
    let crashLooping = false;
    for (const container of pod.status?.containerStatuses ?? []) {
      podRestarts += container.restartCount ?? 0;
      if (container.state?.waiting?.reason === "CrashLoopBackOff") {
        crashLooping = true;
      }
      const terminated = container.lastState?.terminated;
      const finished = terminated?.finishedAt
        ? Date.parse(terminated.finishedAt)
        : Number.NaN;
      if (!Number.isNaN(finished) && finished >= cutoff) {
        summary.recentRestarts += 1;
        if (terminated?.reason === "OOMKilled") {
          summary.oomKilledRecentCount += 1;
        }
      }
    }
    summary.totalRestarts += podRestarts;
    summary.maxRestarts = Math.max(summary.maxRestarts, podRestarts);
    if (crashLooping) summary.crashLoopingCount += 1;
  }
  return summary;
}

// ---------------------------------------------------------------------------
// CronJobs
// ---------------------------------------------------------------------------

const cronJobSchema = z.object({
  spec: z.object({ suspend: z.boolean().optional() }).optional(),
  status: z
    .object({
      active: z.array(z.unknown()).optional(),
      lastScheduleTime: z.string().optional(),
      lastSuccessfulTime: z.string().optional(),
    })
    .optional(),
});

const jobListSchema = z.object({
  items: z
    .array(
      z.object({
        metadata: z.object({
          name: z.string(),
          creationTimestamp: z.string().optional(),
          ownerReferences: z
            .array(z.object({ kind: z.string(), name: z.string() }))
            .optional(),
        }),
        status: z
          .object({
            active: z.number().optional(),
            conditions: z.array(conditionSchema).optional(),
          })
          .optional(),
      }),
    )
    .default([]),
});

export type LastJobStatus = "succeeded" | "failed" | "running" | "pending" | "none";

export interface CronJobSummary {
  found: boolean;
  suspended: boolean;
  activeJobs: number;
  lastSuccessAgeSeconds?: number;
  lastScheduleAgeSeconds?: number;
  lastJobName?: string;
  lastJobStatus: LastJobStatus;
}

function ageSeconds({
  timestamp,
  now,
}: {
  timestamp: string | undefined;
  now: number;
}): number | undefined {
  if (!timestamp) return undefined;
  const time = Date.parse(timestamp);
  return Number.isNaN(time) ? undefined : Math.max(0, Math.round((now - time) / 1000));
}

export function summarizeCronJob({
  cronJob,
  jobs,
  name,
  now = Date.now(),
}: {
  cronJob: unknown;
  jobs: unknown;
  name: string;
  now?: number;
}): CronJobSummary {
  const parsed = cronJobSchema.safeParse(cronJob);
  if (!parsed.success) {
    return { found: false, suspended: false, activeJobs: 0, lastJobStatus: "none" };
  }
  const { spec, status } = parsed.data;
  const owned = (jobListSchema.safeParse(jobs).data?.items ?? [])
    .filter((job) =>
      (job.metadata.ownerReferences ?? []).some(
        (owner) => owner.kind === "CronJob" && owner.name === name,
      ),
    )
    .toSorted((a, b) =>
      (b.metadata.creationTimestamp ?? "").localeCompare(
        a.metadata.creationTimestamp ?? "",
      ),
    );
  const last = owned[0];
  let lastJobStatus: LastJobStatus = "none";
  if (last) {
    const conditions = last.status?.conditions ?? [];
    const isTrue = (type: string) =>
      conditions.some((c) => c.type === type && c.status === "True");
    lastJobStatus = isTrue("Complete")
      ? "succeeded"
      : isTrue("Failed")
        ? "failed"
        : (last.status?.active ?? 0) > 0
          ? "running"
          : "pending";
  }
  return {
    found: true,
    suspended: spec?.suspend === true,
    activeJobs: status?.active?.length ?? 0,
    lastSuccessAgeSeconds: ageSeconds({ timestamp: status?.lastSuccessfulTime, now }),
    lastScheduleAgeSeconds: ageSeconds({ timestamp: status?.lastScheduleTime, now }),
    lastJobName: last?.metadata.name,
    lastJobStatus,
  };
}

// ---------------------------------------------------------------------------
// Nodes
// ---------------------------------------------------------------------------

const nodeListSchema = z.object({
  items: z
    .array(
      z.object({
        metadata: z.object({ name: z.string() }),
        spec: z.object({ unschedulable: z.boolean().optional() }).optional(),
        status: z.object({ conditions: z.array(conditionSchema).optional() }).optional(),
      }),
    )
    .default([]),
});

export interface NodesSummary {
  nodeCount: number;
  readyCount: number;
  notReadyCount: number;
  notReadyNodes: string[];
  unschedulableCount: number;
  pressureCount: number;
}

export function summarizeNodes({ body }: { body: unknown }): NodesSummary {
  const nodes = nodeListSchema.safeParse(body).data?.items ?? [];
  const summary: NodesSummary = {
    nodeCount: nodes.length,
    readyCount: 0,
    notReadyCount: 0,
    notReadyNodes: [],
    unschedulableCount: 0,
    pressureCount: 0,
  };
  for (const node of nodes) {
    const conditions = node.status?.conditions ?? [];
    const ready = conditions.some((c) => c.type === "Ready" && c.status === "True");
    if (ready) summary.readyCount += 1;
    else {
      summary.notReadyCount += 1;
      if (summary.notReadyNodes.length < MAX_LISTED_NAMES) {
        summary.notReadyNodes.push(node.metadata.name);
      }
    }
    if (node.spec?.unschedulable === true) summary.unschedulableCount += 1;
    if (
      conditions.some(
        (c) =>
          ["MemoryPressure", "DiskPressure", "PIDPressure"].includes(c.type) &&
          c.status === "True",
      )
    ) {
      summary.pressureCount += 1;
    }
  }
  return summary;
}

// ---------------------------------------------------------------------------
// Client helper
// ---------------------------------------------------------------------------

/** A GET the collectors share; the response carries `error` on transport failure. */
export function getPath({
  client,
  path,
  query,
}: {
  client: KubernetesTransportClient;
  path: string;
  query?: Record<string, string>;
}): Promise<KubernetesResponse> {
  return client.exec({ path, ...(query ? { query } : {}) });
}
