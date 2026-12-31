/**
 * Recorded-shape Kubernetes API objects (trimmed from real `kubectl get -o
 * json` output) for the unit tests, served by a fake API server.
 */
const NOW = Date.now();
const ago = (minutes: number): string => new Date(NOW - minutes * 60_000).toISOString();

export const deployment = ({
  replicas = 3,
  ready = 3,
  updated = 3,
  available = 3,
  total = 3,
  generation = 5,
  observed = 5,
  paused = false,
  deadlineExceeded = false,
}: {
  replicas?: number;
  ready?: number;
  updated?: number;
  available?: number;
  total?: number;
  generation?: number;
  observed?: number;
  paused?: boolean;
  deadlineExceeded?: boolean;
} = {}) => ({
  apiVersion: "apps/v1",
  kind: "Deployment",
  metadata: { name: "api", namespace: "web", generation },
  spec: { replicas, paused },
  status: {
    observedGeneration: observed,
    replicas: total,
    updatedReplicas: updated,
    readyReplicas: ready,
    availableReplicas: available,
    conditions: deadlineExceeded
      ? [{ type: "Progressing", status: "False", reason: "ProgressDeadlineExceeded" }]
      : [{ type: "Available", status: "True", reason: "MinimumReplicasAvailable" }],
  },
});

export const statefulSet = ({ replicas = 2, ready = 2, updated = 2 } = {}) => ({
  kind: "StatefulSet",
  metadata: { name: "db", namespace: "data", generation: 1 },
  spec: { replicas },
  status: { observedGeneration: 1, replicas, readyReplicas: ready, updatedReplicas: updated },
});

export const daemonSet = ({ desired = 3, ready = 3, updated = 3, available = 3 } = {}) => ({
  kind: "DaemonSet",
  metadata: { name: "agent", namespace: "kube-system", generation: 2 },
  status: {
    observedGeneration: 2,
    desiredNumberScheduled: desired,
    numberReady: ready,
    updatedNumberScheduled: updated,
    numberAvailable: available,
  },
});

export const pod = ({
  name,
  phase = "Running",
  ready = true,
  restarts = 0,
  crashLoop = false,
  lastTerminated,
}: {
  name: string;
  phase?: string;
  ready?: boolean;
  restarts?: number;
  crashLoop?: boolean;
  lastTerminated?: { reason: string; minutesAgo: number };
}) => ({
  metadata: { name },
  status: {
    phase,
    conditions: [{ type: "Ready", status: ready ? "True" : "False" }],
    containerStatuses: [
      {
        name: "app",
        restartCount: restarts,
        state: crashLoop ? { waiting: { reason: "CrashLoopBackOff" } } : { running: {} },
        ...(lastTerminated
          ? {
              lastState: {
                terminated: {
                  reason: lastTerminated.reason,
                  finishedAt: ago(lastTerminated.minutesAgo),
                },
              },
            }
          : {}),
      },
    ],
  },
});

export const podList = (items: unknown[], more = false) => ({
  kind: "PodList",
  metadata: more ? { continue: "ENCODED" } : {},
  items,
});

export const cronJob = ({
  suspend = false,
  successMinutesAgo,
  scheduleMinutesAgo = 5,
}: {
  suspend?: boolean;
  successMinutesAgo?: number;
  scheduleMinutesAgo?: number;
} = {}) => ({
  kind: "CronJob",
  metadata: { name: "backup", namespace: "ops" },
  spec: { suspend, schedule: "*/10 * * * *" },
  status: {
    lastScheduleTime: ago(scheduleMinutesAgo),
    ...(successMinutesAgo === undefined ? {} : { lastSuccessfulTime: ago(successMinutesAgo) }),
  },
});

export const job = ({
  name,
  owner = "backup",
  minutesAgo,
  state,
}: {
  name: string;
  owner?: string;
  minutesAgo: number;
  state: "Complete" | "Failed" | "running";
}) => ({
  metadata: {
    name,
    creationTimestamp: ago(minutesAgo),
    ownerReferences: [{ kind: "CronJob", name: owner }],
  },
  status:
    state === "running"
      ? { active: 1 }
      : { conditions: [{ type: state, status: "True" }] },
});

export const node = ({
  name,
  ready = true,
  unschedulable = false,
  pressure,
}: {
  name: string;
  ready?: boolean;
  unschedulable?: boolean;
  pressure?: string;
}) => ({
  metadata: { name },
  spec: { unschedulable },
  status: {
    conditions: [
      { type: "Ready", status: ready ? "True" : "False" },
      { type: "MemoryPressure", status: pressure === "MemoryPressure" ? "True" : "False" },
      { type: "DiskPressure", status: "False" },
    ],
  },
});

/** A kubeconfig document pointing at `server` with a static token. */
export const kubeconfigFor = ({
  server,
  token = "test-token",
  caData,
}: {
  server: string;
  token?: string;
  caData?: string;
}): string => `apiVersion: v1
kind: Config
current-context: test
clusters:
  - name: test-cluster
    cluster:
      server: ${server}
${caData ? `      certificate-authority-data: ${caData}\n` : ""}contexts:
  - name: test
    context: { cluster: test-cluster, user: test-user }
users:
  - name: test-user
    user:
      token: ${token}
`;
