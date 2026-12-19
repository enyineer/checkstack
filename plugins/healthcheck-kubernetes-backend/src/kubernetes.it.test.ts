import { beforeAll, expect, it } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { parse } from "yaml";
import { describeItOptIn, runProbe, waitFor } from "@checkstack/test-utils-backend";
import { CronJobCollector } from "./cronjob-collector";
import { NodesCollector } from "./nodes-collector";
import { PodsCollector } from "./pods-collector";
import { KubernetesHealthCheckStrategy } from "./strategy";
import { WorkloadCollector } from "./workload-collector";
import { connectionFromKubeconfig } from "./kubeconfig";

// A REAL single-node Kubernetes (k3s). Opt-in because it is heavy:
//
//   docker compose -f docker-compose-it.yml --profile kubernetes up -d --wait k3s
//   CHECKSTACK_IT_KUBERNETES=1 bun run test:it:protocols plugins/healthcheck-kubernetes
//
// The kubeconfig k3s writes authenticates with a CLIENT CERTIFICATE and a
// private CA, so this also proves the mTLS path of the plain-HTTPS client.

const KUBECONFIG_PATH = path.resolve(import.meta.dir, "../../../test-fixtures/it/k3s/kubeconfig.yaml");
const PORT = process.env.CHECKSTACK_IT_K3S_PORT ?? "25643";

const NAMESPACE = "checkstack-it";
const PAUSE_IMAGE = "rancher/mirrored-pause:3.6";

/** The k3s kubeconfig with its server rewritten to the published port. */
function itKubeconfig(): string {
  const document = parse(readFileSync(KUBECONFIG_PATH, "utf8")) as {
    clusters: { cluster: { server: string } }[];
  };
  for (const entry of document.clusters) {
    entry.cluster.server = `https://127.0.0.1:${PORT}`;
  }
  return JSON.stringify(document);
}

async function api({ method = "GET", apiPath, body }: { method?: string; apiPath: string; body?: unknown }) {
  const connection = connectionFromKubeconfig({ yaml: itKubeconfig() });
  const response = await fetch(`${connection.server}${apiPath}`, {
    method,
    headers: { "content-type": "application/json", accept: "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    tls: { ca: connection.caPem, cert: connection.clientCertPem, key: connection.clientKeyPem },
  });
  return { status: response.status, json: (await response.json().catch(() => undefined)) as unknown };
}

const strategy = new KubernetesHealthCheckStrategy();
const strategyConfig = () => ({ kubeconfig: itKubeconfig(), timeout: 10_000 });

describeItOptIn({
  flag: "CHECKSTACK_IT_KUBERNETES",
  name: "Kubernetes strategy + collectors (k3s)",
  fn: () => {
  beforeAll(async () => {
    expect(existsSync(KUBECONFIG_PATH)).toBe(true);
    await waitFor({
      check: async () => (await api({ apiPath: "/readyz" }).catch(() => ({ status: 0 }))).status === 200,
      timeoutMs: 120_000,
      intervalMs: 2000,
      description: "the k3s API server",
    });
    await api({ method: "POST", apiPath: "/api/v1/namespaces", body: { metadata: { name: NAMESPACE } } });
    const labels = { app: "it-web" };
    await api({
      method: "POST",
      apiPath: `/apis/apps/v1/namespaces/${NAMESPACE}/deployments`,
      body: {
        metadata: { name: "web" },
        spec: {
          replicas: 2,
          selector: { matchLabels: labels },
          template: {
            metadata: { labels },
            spec: { containers: [{ name: "pause", image: PAUSE_IMAGE, imagePullPolicy: "IfNotPresent" }] },
          },
        },
      },
    });
    // A deployment whose pod can never start: never ready.
    await api({
      method: "POST",
      apiPath: `/apis/apps/v1/namespaces/${NAMESPACE}/deployments`,
      body: {
        metadata: { name: "broken" },
        spec: {
          replicas: 1,
          selector: { matchLabels: { app: "it-broken" } },
          template: {
            metadata: { labels: { app: "it-broken" } },
            spec: { containers: [{ name: "x", image: "registry.invalid/does-not-exist:0", imagePullPolicy: "IfNotPresent" }] },
          },
        },
      },
    });
    await api({
      method: "POST",
      apiPath: `/apis/batch/v1/namespaces/${NAMESPACE}/cronjobs`,
      body: {
        metadata: { name: "tick" },
        spec: {
          schedule: "* * * * *",
          jobTemplate: {
            spec: {
              template: {
                spec: {
                  restartPolicy: "Never",
                  containers: [{ name: "tick", image: "busybox:1.36", command: ["true"] }],
                },
              },
            },
          },
        },
      },
    });
  }, 180_000);

  it("nodes: the single node is ready", async () => {
    const outcome = await runProbe({
      strategy,
      strategyConfig: strategyConfig(),
      collector: new NodesCollector(),
      collectorConfig: {},
      rules: [
        { field: "notReadyCount", operator: "equals", value: 0 },
        { field: "readyCount", operator: "greaterThanOrEqual", value: 1 },
      ],
    });
    expect(outcome.transportFailure).toBeUndefined();
    expect(outcome.verdict).toBe("healthy");
  });

  it("workload: a Deployment becomes ready and its rollout completes", async () => {
    await waitFor({
      check: async () => {
        const outcome = await runProbe({
          strategy,
          strategyConfig: strategyConfig(),
          collector: new WorkloadCollector(),
          collectorConfig: { kind: "Deployment", namespace: NAMESPACE, name: "web" },
        });
        return outcome.result?.rolloutComplete === true;
      },
      timeoutMs: 120_000,
      intervalMs: 3000,
      description: "the web Deployment to roll out",
    });
    const outcome = await runProbe({
      strategy,
      strategyConfig: strategyConfig(),
      collector: new WorkloadCollector(),
      collectorConfig: { kind: "Deployment", namespace: NAMESPACE, name: "web" },
      rules: [{ field: "readyReplicas", operator: "equals", value: 2 }],
    });
    expect(outcome.result).toMatchObject({ found: true, desiredReplicas: 2, readyReplicas: 2, rolloutStatus: "complete" });
    expect(outcome.verdict).toBe("healthy");
  }, 180_000);

  it("workload: a Deployment that cannot start is a completed probe with readyReplicas 0", async () => {
    const outcome = await runProbe({
      strategy,
      strategyConfig: strategyConfig(),
      collector: new WorkloadCollector(),
      collectorConfig: { kind: "Deployment", namespace: NAMESPACE, name: "broken" },
      rules: [{ field: "rolloutComplete", operator: "isTrue" }],
    });
    expect(outcome.transportFailure).toBeUndefined();
    expect(outcome.result?.readyReplicas).toBe(0);
    expect(outcome.verdict).not.toBe("healthy");
  });

  it("workload: a missing Deployment is found=false, not a failure", async () => {
    const outcome = await runProbe({
      strategy,
      strategyConfig: strategyConfig(),
      collector: new WorkloadCollector(),
      collectorConfig: { kind: "Deployment", namespace: NAMESPACE, name: "nope" },
    });
    expect(outcome.transportFailure).toBeUndefined();
    expect(outcome.result?.found).toBe(false);
  });

  it("pods: the label selector finds the ready pods; the broken ones are metrics", async () => {
    const web = await runProbe({
      strategy,
      strategyConfig: strategyConfig(),
      collector: new PodsCollector(),
      collectorConfig: { namespace: NAMESPACE, labelSelector: "app=it-web" },
      rules: [
        { field: "podCount", operator: "equals", value: 2 },
        { field: "notReadyCount", operator: "equals", value: 0 },
      ],
    });
    expect(web.transportFailure).toBeUndefined();
    expect(web.verdict).toBe("healthy");

    const broken = await runProbe({
      strategy,
      strategyConfig: strategyConfig(),
      collector: new PodsCollector(),
      collectorConfig: { namespace: NAMESPACE, labelSelector: "app=it-broken" },
    });
    expect(broken.result?.notReadyCount).toBe(1);
    expect(broken.result?.readyCount).toBe(0);
  });

  it("cronjob: after its first run the last job status and success age are reported", async () => {
    await waitFor({
      check: async () => {
        const outcome = await runProbe({
          strategy,
          strategyConfig: strategyConfig(),
          collector: new CronJobCollector(),
          collectorConfig: { namespace: NAMESPACE, name: "tick" },
        });
        return outcome.result?.lastSuccessAgeSeconds !== undefined;
      },
      timeoutMs: 170_000,
      intervalMs: 5000,
      description: "the CronJob's first successful run",
    });
    const outcome = await runProbe({
      strategy,
      strategyConfig: strategyConfig(),
      collector: new CronJobCollector(),
      collectorConfig: { namespace: NAMESPACE, name: "tick" },
      rules: [{ field: "lastSuccessAgeSeconds", operator: "lessThan", value: 300 }],
    });
    expect(outcome.result?.found).toBe(true);
    expect(outcome.result?.lastJobStatus).toBe("succeeded");
    expect(outcome.verdict).toBe("healthy");
  }, 200_000);

  it("a token the cluster does not know is a transport failure", async () => {
    const document = parse(itKubeconfig()) as { users: { user: Record<string, unknown> }[] };
    document.users[0] = { ...document.users[0], user: { token: "not-a-token" } };
    const outcome = await runProbe({
      strategy,
      strategyConfig: { kubeconfig: JSON.stringify(document), timeout: 10_000 },
      collector: new NodesCollector(),
      collectorConfig: {},
    });
    expect(outcome.transportFailure).toContain("refused the credentials");
  });
  },
});
