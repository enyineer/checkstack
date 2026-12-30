import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { startTestHttpServer, type TestHttpServer } from "@checkstack/test-utils-backend";
import { CronJobCollector } from "./cronjob-collector";
import {
  cronJob,
  daemonSet,
  deployment,
  job,
  kubeconfigFor,
  node,
  pod,
  podList,
  statefulSet,
} from "./fixtures";
import {
  IN_CLUSTER_ENV,
  connectionFromKubeconfig,
  connectionFromServiceAccount,
  readInClusterEnabled,
} from "./kubeconfig";
import { checkName, summarizePods, summarizeWorkload } from "./k8s-logic";
import { NodesCollector } from "./nodes-collector";
import { PodsCollector } from "./pods-collector";
import { KubernetesHealthCheckStrategy } from "./strategy";
import { WorkloadCollector } from "./workload-collector";

/** The fake API server: path -> JSON body (or a status). */
const routes = new Map<string, { status?: number; body?: unknown }>();
let server: TestHttpServer;

beforeAll(() => {
  server = startTestHttpServer({
    handler: (request) => {
      const url = new URL(request.url);
      if (request.headers.get("authorization") !== "Bearer test-token") {
        return Response.json({ kind: "Status", code: 401 }, { status: 401 });
      }
      const next = url.searchParams.get("continue");
      const route =
        routes.get(`${url.pathname}?continue=${next}`) ??
        routes.get(url.pathname);
      if (!route) return Response.json({ kind: "Status", code: 404 }, { status: 404 });
      return Response.json(route.body ?? {}, { status: route.status ?? 200 });
    },
  });
});
afterAll(async () => {
  await server.stop();
});

function strategy() {
  return new KubernetesHealthCheckStrategy();
}

async function connect({ token = "test-token" }: { token?: string } = {}) {
  const connected = await strategy().createClient({
    config: { kubeconfig: kubeconfigFor({ server: server.url, token }), timeout: 5000 },
  });
  return connected.client;
}

const run = {
  workload: async (config: { kind?: "Deployment" | "StatefulSet" | "DaemonSet"; namespace: string; name: string }) =>
    new WorkloadCollector().execute({
      config: { kind: "Deployment", ...config },
      client: await connect(),
      pluginId: "healthcheck-kubernetes",
    }),
};

describe("workload rollout", () => {
  it("a fully rolled-out Deployment is complete", () => {
    expect(summarizeWorkload({ kind: "Deployment", body: deployment() })).toMatchObject({
      found: true,
      desiredReplicas: 3,
      readyReplicas: 3,
      rolloutComplete: true,
      rolloutStatus: "complete",
    });
  });

  it("a rollout in flight is progressing, not failed", () => {
    const summary = summarizeWorkload({
      kind: "Deployment",
      body: deployment({ updated: 1, ready: 3, available: 3, total: 4 }),
    });
    expect(summary.rolloutStatus).toBe("progressing");
    expect(summary.rolloutComplete).toBe(false);
  });

  it("a controller that has not seen the latest generation is progressing", () => {
    expect(
      summarizeWorkload({ kind: "Deployment", body: deployment({ generation: 6, observed: 5 }) }).rolloutStatus,
    ).toBe("progressing");
  });

  it("ProgressDeadlineExceeded is stalled; a paused Deployment is paused", () => {
    expect(
      summarizeWorkload({ kind: "Deployment", body: deployment({ ready: 1, deadlineExceeded: true }) }).rolloutStatus,
    ).toBe("stalled");
    expect(summarizeWorkload({ kind: "Deployment", body: deployment({ paused: true }) }).rolloutStatus).toBe("paused");
  });

  it("StatefulSet and DaemonSet use their own status fields", () => {
    expect(summarizeWorkload({ kind: "StatefulSet", body: statefulSet() }).rolloutComplete).toBe(true);
    expect(summarizeWorkload({ kind: "StatefulSet", body: statefulSet({ ready: 1 }) }).readyReplicas).toBe(1);
    const daemon = summarizeWorkload({ kind: "DaemonSet", body: daemonSet({ ready: 2, available: 2 }) });
    expect(daemon).toMatchObject({ desiredReplicas: 3, readyReplicas: 2, rolloutComplete: false });
  });

  it("a Deployment scaled to zero is complete", () => {
    expect(
      summarizeWorkload({
        kind: "Deployment",
        body: deployment({ replicas: 0, ready: 0, updated: 0, available: 0, total: 0 }),
      }).rolloutComplete,
    ).toBe(true);
  });
});

describe("pod summary", () => {
  const now = Date.now();
  const body = podList([
    pod({ name: "ok-1" }),
    pod({ name: "ok-2", restarts: 4, lastTerminated: { reason: "Error", minutesAgo: 600 } }),
    pod({ name: "loop", ready: false, restarts: 12, crashLoop: true, lastTerminated: { reason: "Error", minutesAgo: 2 } }),
    pod({ name: "oom", restarts: 1, lastTerminated: { reason: "OOMKilled", minutesAgo: 10 } }),
    pod({ name: "stuck", phase: "Pending", ready: false }),
    pod({ name: "done", phase: "Succeeded", ready: false }),
    pod({ name: "dead", phase: "Failed", ready: false }),
  ]);

  it("counts readiness, restarts, crash loops and recent OOM kills", () => {
    const summary = summarizePods({ body, restartWindowMinutes: 60, now });
    expect(summary.podCount).toBe(6); // the Succeeded pod is not counted
    expect(summary.readyCount).toBe(3);
    expect(summary.notReadyCount).toBe(3);
    expect(summary.notReadyPods).toEqual(["loop", "stuck", "dead"]);
    expect(summary.pendingCount).toBe(1);
    expect(summary.failedCount).toBe(1);
    expect(summary.totalRestarts).toBe(17);
    expect(summary.maxRestarts).toBe(12);
    expect(summary.recentRestarts).toBe(2); // loop (2m) and oom (10m); not the 600m one
    expect(summary.crashLoopingCount).toBe(1);
    expect(summary.oomKilledRecentCount).toBe(1);
  });

  it("a wider window sees older restarts", () => {
    expect(summarizePods({ body, restartWindowMinutes: 1000, now }).recentRestarts).toBe(3);
  });

  it("no pods is a count of zero", () => {
    expect(summarizePods({ body: podList([]), restartWindowMinutes: 60 }).podCount).toBe(0);
  });
});

describe("names are checked before they reach a path", () => {
  it("rejects traversal and uppercase", () => {
    expect(checkName({ value: "../../secrets", label: "Name" }).ok).toBe(false);
    expect(checkName({ value: "Web", label: "Name" }).ok).toBe(false);
    expect(checkName({ value: "web-1.prod", label: "Name" }).ok).toBe(true);
  });
});

describe("collectors against the fake API server", () => {
  it("workload: found, readiness and rollout come from the API", async () => {
    routes.set("/apis/apps/v1/namespaces/web/deployments/api", { body: deployment({ ready: 2, available: 2 }) });
    const outcome = await run.workload({ namespace: "web", name: "api" });
    expect(outcome.error).toBeUndefined();
    expect(outcome.result.readyReplicas).toBe(2);
    expect(outcome.result.rolloutComplete).toBe(false);
  });

  it("workload: a 404 is found=false, not an error", async () => {
    const outcome = await run.workload({ namespace: "web", name: "missing" });
    expect(outcome.error).toBeUndefined();
    expect(outcome.result.found).toBe(false);
    expect(outcome.result.rolloutStatus).toBe("missing");
  });

  it("workload: a path-escaping name never reaches the server", async () => {
    server.clear();
    const outcome = await run.workload({ namespace: "web", name: "../x" });
    expect(outcome.error).toContain("not a valid Kubernetes name");
    expect(server.requests).toHaveLength(0);
  });

  it("workload: a refused token (403) is a transport failure naming the path", async () => {
    routes.set("/apis/apps/v1/namespaces/web/deployments/forbidden", { status: 403, body: { kind: "Status" } });
    const outcome = await run.workload({ namespace: "web", name: "forbidden" });
    expect(outcome.error).toContain("refused the credentials");
    expect(outcome.error).toContain("/deployments/forbidden");
  });

  it("workload: a 500 from the API server is a transport failure", async () => {
    routes.set("/apis/apps/v1/namespaces/web/deployments/boom", { status: 500 });
    expect((await run.workload({ namespace: "web", name: "boom" })).error).toContain("HTTP 500");
  });

  it("workload: a wrong token is rejected by the API (401) as a transport failure", async () => {
    const client = await connect({ token: "wrong" });
    const outcome = await new WorkloadCollector().execute({
      config: { kind: "Deployment", namespace: "web", name: "api" },
      client,
      pluginId: "healthcheck-kubernetes",
    });
    expect(outcome.error).toContain("401");
  });

  it("pods: selector and limit are sent; a long list is flagged truncated", async () => {
    routes.set("/api/v1/namespaces/web/pods", { body: podList([pod({ name: "a" })], true) });
    server.clear();
    const outcome = await new PodsCollector().execute({
      config: { namespace: "web", labelSelector: "app=api", restartWindowMinutes: 60 },
      client: await connect(),
      pluginId: "healthcheck-kubernetes",
    });
    expect(outcome.error).toBeUndefined();
    expect(outcome.result.truncated).toBe(true);
    expect(server.requests[0]?.path).toBe("/api/v1/namespaces/web/pods?limit=500&labelSelector=app%3Dapi");
  });

  it("pods: unready pods are metrics, never an error", async () => {
    routes.set("/api/v1/pods", { body: podList([pod({ name: "bad", ready: false, crashLoop: true, restarts: 9 })]) });
    const outcome = await new PodsCollector().execute({
      config: { restartWindowMinutes: 60 },
      client: await connect(),
      pluginId: "healthcheck-kubernetes",
    });
    expect(outcome.error).toBeUndefined();
    expect(outcome.result.notReadyCount).toBe(1);
    expect(outcome.result.crashLoopingCount).toBe(1);
  });

  it("cronjob: age of the last success and the newest job's status", async () => {
    routes.set("/apis/batch/v1/namespaces/ops/cronjobs/backup", { body: cronJob({ successMinutesAgo: 30 }) });
    routes.set("/apis/batch/v1/namespaces/ops/jobs", {
      body: {
        items: [
          job({ name: "backup-1", minutesAgo: 40, state: "Complete" }),
          job({ name: "backup-2", minutesAgo: 5, state: "Failed" }),
          job({ name: "other-1", owner: "other", minutesAgo: 1, state: "Complete" }),
        ],
      },
    });
    const outcome = await new CronJobCollector().execute({
      config: { namespace: "ops", name: "backup" },
      client: await connect(),
      pluginId: "healthcheck-kubernetes",
    });
    expect(outcome.error).toBeUndefined();
    expect(outcome.result.lastJobStatus).toBe("failed");
    expect(outcome.result.lastJobName).toBe("backup-2");
    expect(outcome.result.lastSuccessAgeSeconds).toBeGreaterThanOrEqual(1799);
    expect(outcome.result.lastSuccessAgeSeconds).toBeLessThanOrEqual(1810);
  });

  it("cronjob: reads the job list to its end, and says when it stopped", async () => {
    const path = "/apis/batch/v1/namespaces/big/jobs";
    routes.set("/apis/batch/v1/namespaces/big/cronjobs/backup", { body: cronJob({}) });
    routes.set(path, {
      body: {
        metadata: { continue: "page2" },
        items: [job({ name: "backup-1", minutesAgo: 40, state: "Complete" })],
      },
    });
    routes.set(`${path}?continue=page2`, {
      body: { items: [job({ name: "backup-2", minutesAgo: 5, state: "Failed" })] },
    });
    const execute = async () =>
      new CronJobCollector().execute({
        config: { namespace: "big", name: "backup" },
        client: await connect(),
        pluginId: "healthcheck-kubernetes",
      });
    const whole = await execute();
    expect(whole.error).toBeUndefined();
    expect(whole.result.lastJobName).toBe("backup-2");

    expect(whole.result.truncated).toBe(false);

    // A list that never ends is cut, and the result says so.
    routes.set(`${path}?continue=page2`, {
      body: { metadata: { continue: "page2" }, items: [] },
    });
    const endless = await execute();
    expect(endless.error).toBeUndefined();
    expect(endless.result.truncated).toBe(true);
  });

  it("cronjob: never succeeded leaves the age absent; a missing cronjob is found=false", async () => {
    routes.set("/apis/batch/v1/namespaces/ops/cronjobs/new", { body: cronJob({}) });
    routes.set("/apis/batch/v1/namespaces/ops/jobs", { body: { items: [] } });
    const fresh = await new CronJobCollector().execute({
      config: { namespace: "ops", name: "new" },
      client: await connect(),
      pluginId: "healthcheck-kubernetes",
    });
    expect(fresh.result.lastSuccessAgeSeconds).toBeUndefined();
    expect(fresh.result.lastJobStatus).toBe("none");
    const gone = await new CronJobCollector().execute({
      config: { namespace: "ops", name: "gone" },
      client: await connect(),
      pluginId: "healthcheck-kubernetes",
    });
    expect(gone.error).toBeUndefined();
    expect(gone.result.found).toBe(false);
  });

  it("nodes: readiness, cordons and pressure", async () => {
    routes.set("/api/v1/nodes", {
      body: {
        items: [
          node({ name: "n1" }),
          node({ name: "n2", ready: false }),
          node({ name: "n3", unschedulable: true, pressure: "MemoryPressure" }),
        ],
      },
    });
    const outcome = await new NodesCollector().execute({
      config: {},
      client: await connect(),
      pluginId: "healthcheck-kubernetes",
    });
    expect(outcome.error).toBeUndefined();
    expect(outcome.result).toMatchObject({
      nodeCount: 3,
      readyCount: 2,
      notReadyCount: 1,
      notReadyNodes: ["n2"],
      unschedulableCount: 1,
      pressureCount: 1,
    });
  });

  it("an unreachable API server is a transport failure", async () => {
    const connected = await strategy().createClient({
      config: { kubeconfig: kubeconfigFor({ server: "http://127.0.0.1:1" }), timeout: 1000 },
    });
    const outcome = await new NodesCollector().execute({
      config: {},
      client: connected.client,
      pluginId: "healthcheck-kubernetes",
    });
    expect(outcome.error).toBeTruthy();
  });
});

describe("kubeconfig parsing", () => {
  it("reads server, token and inline CA", () => {
    const ca = Buffer.from("-----BEGIN CERTIFICATE-----\nabc\n-----END CERTIFICATE-----").toString("base64");
    const connection = connectionFromKubeconfig({
      yaml: kubeconfigFor({ server: "https://k8s.example:6443/", caData: ca }),
    });
    expect(connection.server).toBe("https://k8s.example:6443");
    expect(connection.token).toBe("test-token");
    expect(connection.caPem).toContain("BEGIN CERTIFICATE");
    expect(connection.insecureSkipTlsVerify).toBe(false);
  });

  it("refuses exec plugins and file-based credentials with a way out", () => {
    const exec = kubeconfigFor({ server: "https://x" }).replace("token: test-token", "exec: { command: aws }");
    expect(() => connectionFromKubeconfig({ yaml: exec })).toThrow("exec or auth-provider");
    const file = kubeconfigFor({ server: "https://x" }).replace("token: test-token", "tokenFile: /x");
    expect(() => connectionFromKubeconfig({ yaml: file })).toThrow("files on disk");
  });

  it("explains a missing context, bad YAML and absent credentials", () => {
    expect(() => connectionFromKubeconfig({ yaml: kubeconfigFor({ server: "https://x" }), context: "nope" })).toThrow('no context named "nope"');
    expect(() => connectionFromKubeconfig({ yaml: "a: [" })).toThrow("not valid YAML");
    expect(() => connectionFromKubeconfig({ yaml: kubeconfigFor({ server: "https://x" }).replace("token: test-token", "{}") })).toThrow("no token");
  });
});

describe("in-cluster service account (operator opt-in)", () => {
  const read = async (path: string) => (path.endsWith("token") ? "sa-token\n" : "CA-PEM");

  it("is OFF unless the operator sets the environment variable", () => {
    expect(readInClusterEnabled({ env: {} })).toBe(false);
    expect(readInClusterEnabled({ env: { [IN_CLUSTER_ENV]: "false" } })).toBe(false);
    expect(readInClusterEnabled({ env: { [IN_CLUSTER_ENV]: "true" } })).toBe(true);
  });

  it("a check that asks for it while disabled fails before any request", async () => {
    server.clear();
    await expect(
      new KubernetesHealthCheckStrategy({ env: {} }).createClient({ config: { authMode: "in-cluster" } }),
    ).rejects.toThrow(IN_CLUSTER_ENV);
    expect(server.requests).toHaveLength(0);
  });

  it("when enabled, uses the pod's token and CA", async () => {
    const connection = await connectionFromServiceAccount({
      env: { KUBERNETES_SERVICE_HOST: "10.96.0.1", KUBERNETES_SERVICE_PORT: "443" },
      read,
    });
    expect(connection).toMatchObject({ server: "https://10.96.0.1:443", token: "sa-token", caPem: "CA-PEM" });
    const v6 = await connectionFromServiceAccount({ env: { KUBERNETES_SERVICE_HOST: "fd00::1" }, read });
    expect(v6.server).toBe("https://[fd00::1]:443");
  });

  it("outside a pod it explains itself", async () => {
    await expect(connectionFromServiceAccount({ env: {}, read })).rejects.toThrow("Not running inside a Kubernetes pod");
  });

  it("an enabled strategy authenticates with the service account token", async () => {
    routes.set("/api/v1/nodes", { body: { items: [] } });
    const enabled = new KubernetesHealthCheckStrategy({
      env: { [IN_CLUSTER_ENV]: "true" },
      loadServiceAccount: async () => ({ server: server.url, token: "test-token", insecureSkipTlsVerify: false }),
    });
    const connected = await enabled.createClient({ config: { authMode: "in-cluster" } });
    const outcome = await new NodesCollector().execute({ config: {}, client: connected.client, pluginId: "x" });
    expect(outcome.error).toBeUndefined();
  });
});
