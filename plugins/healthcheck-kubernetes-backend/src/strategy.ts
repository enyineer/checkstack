import { z } from "zod";
import {
  field,
  extractErrorMessage,
  Versioned,
  configString,
  secret,
} from "@checkstack/common";
import {
  createGuardedFetch,
  resolveAndValidateHost,
  MAX_IDENTIFIER_CHARS,
  MAX_PEM_CHARS,
} from "@checkstack/backend-api";
import {
  HealthCheckStrategyBase,
  HealthCheckRunForAggregation,
  VersionedAggregated,
  aggregatedAverage,
  aggregatedCounter,
  mergeAverage,
  mergeCounter,
  baseStrategyConfigSchema,
  type ConnectedClient,
  type InferAggregatedResult,
  type StrategyTemplate,
  type TransportTimings,
} from "@checkstack/healthcheck-backend-api";
import {
  healthResultNumber,
  healthResultSchema,
  healthResultString,
  StrategyCategory,
} from "@checkstack/healthcheck-common";
import {
  connectionFromKubeconfig,
  connectionFromServiceAccount,
  readInClusterEnabled,
  IN_CLUSTER_ENV,
  type KubernetesConnection,
} from "./kubeconfig";
import {
  kubernetesTransportPlugin,
  type KubernetesRequest,
  type KubernetesResponse,
  type KubernetesTransportClient,
} from "./transport-client";

// ============================================================================
// SCHEMAS
// ============================================================================

export const kubernetesConfigSchema = baseStrategyConfigSchema.extend({
  authMode: field
    .enum(["kubeconfig", "in-cluster"], {
      label: "Authentication",
      description: "How Checkstack authenticates to the cluster",
      labels: {
        kubeconfig: {
          label: "Kubeconfig",
          description:
            "Paste a kubeconfig (stored encrypted). Use a read-only service account.",
        },
        "in-cluster": {
          label: "Checkstack's own service account",
          description:
            "Only works when an administrator has turned it on for this Checkstack.",
        },
      },
    })
    .default("kubeconfig"),
  kubeconfig: secret({
    id: "kubeconfig",
    "x-hidden-when": { authMode: ["in-cluster"] },
    "x-multiline": true,
  })
    .max(MAX_PEM_CHARS)
    .optional()
    .describe(
      "A kubeconfig with inline credentials (token or client certificate). Needs only get and list on the objects you check.",
    )
    .meta({ title: "Kubeconfig" }),
  context: configString({ "x-hidden-when": { authMode: ["in-cluster"] } })
    .max(MAX_IDENTIFIER_CHARS)
    .optional()
    .describe(
      "Which context of the kubeconfig to use. Leave empty to use the one the kubeconfig marks as current.",
    )
    .meta({ title: "Context" }),
});

export type KubernetesConfig = z.infer<typeof kubernetesConfigSchema>;

const kubernetesResultSchema = healthResultSchema({
  apiMs: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "API response time",
    "x-chart-unit": "ms",
    "x-chart-good-direction": "down",
    "x-chart-priority": 10,
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "lower-is-better",
    "x-anomaly-sensitivity": 2,
    "x-anomaly-confirmation-window": 3,
    "x-anomaly-min-absolute-delta": 100,
    "x-anomaly-min-relative-delta": 0.5,
  }),
  error: healthResultString({
    "x-chart-type": "status",
    "x-chart-label": "Error",
    "x-anomaly-enabled": false,
  }).optional(),
});

type KubernetesResult = z.infer<typeof kubernetesResultSchema>;

const kubernetesAggregatedFields = {
  avgApiMs: aggregatedAverage({
    "x-chart-type": "line",
    "x-chart-label": "Avg API response time",
    "x-chart-unit": "ms",
    "x-chart-priority": 10,
    "x-anomaly-enabled": false,
  }),
  errorCount: aggregatedCounter({
    "x-chart-type": "counter",
    "x-chart-label": "Errors",
    "x-chart-priority": 20,
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "lower-is-better",
    "x-anomaly-confirmation-window": 3,
    "x-anomaly-min-absolute-delta": 1,
  }),
};

type KubernetesAggregatedResult = InferAggregatedResult<
  typeof kubernetesAggregatedFields
>;

// ============================================================================
// STRATEGY
// ============================================================================

/** Largest API response read; a 500-pod list is a few MiB. */
const MAX_RESPONSE_BYTES = 16 * 1024 * 1024;

export interface KubernetesStrategyOptions {
  /** Injected for tests. */
  fetchImpl?: typeof fetch;
  /** Environment read for the in-cluster switch (tests). */
  env?: Record<string, string | undefined>;
  /** Service account reader (tests). */
  loadServiceAccount?: () => Promise<KubernetesConnection>;
}

/** The guarded fetch only logs at debug; a check has no log sink for that. */
const silentLogger = {
  debug: () => {},
  info: () => {},
  warn: () => {},
  error: () => {},
};

export class KubernetesHealthCheckStrategy extends HealthCheckStrategyBase<
  KubernetesConfig,
  KubernetesTransportClient,
  KubernetesResult,
  typeof kubernetesAggregatedFields
> {
  id = "kubernetes";
  transport = kubernetesTransportPlugin;
  label = "Kubernetes";
  description =
    "Check workloads, pods, CronJobs and nodes through the Kubernetes API";
  category = StrategyCategory.INFRASTRUCTURE;
  connectionIsTheCheck = false;
  example = "a Deployment";
  setupInstructions =
    "Create a service account with read-only access (get and list on deployments, statefulsets, daemonsets, pods, jobs, cronjobs and nodes), create a token with `kubectl create token`, and paste a kubeconfig that uses it.";
  /** Starting points shown as type chips in the health-check editor. */
  templates: ReadonlyArray<StrategyTemplate> = [
    {
      id: "k8s-workload",
      label: "Kubernetes workload",
      description: "Check a Deployment, StatefulSet or DaemonSet is rolled out and ready.",
      icon: "Boxes",
      collectors: [{ collectorId: "healthcheck-kubernetes.workload" }],
    },
    {
      id: "k8s-pods",
      label: "Kubernetes pods",
      description: "Check pods matching a label are ready and not restarting.",
      icon: "Container",
      collectors: [{ collectorId: "healthcheck-kubernetes.pods" }],
    },
    {
      id: "k8s-cronjob",
      label: "Kubernetes CronJob",
      description: "Check a CronJob keeps succeeding on schedule.",
      icon: "CalendarClock",
      collectors: [{ collectorId: "healthcheck-kubernetes.cronjob" }],
    },
    {
      id: "k8s-nodes",
      label: "Kubernetes nodes",
      description: "Check cluster nodes are ready and under no pressure.",
      icon: "Server",
      collectors: [{ collectorId: "healthcheck-kubernetes.nodes" }],
    },
  ];

  private readonly fetchImpl: typeof fetch;
  private readonly env: Record<string, string | undefined>;
  private readonly loadServiceAccount: () => Promise<KubernetesConnection>;

  constructor({
    fetchImpl,
    env,
    loadServiceAccount,
  }: KubernetesStrategyOptions = {}) {
    super();
    // Connects to the address the guard checked; a redirect is not followed.
    this.fetchImpl =
      fetchImpl ?? createGuardedFetch({ logger: silentLogger, maxRedirects: 0 });
    this.env = env ?? process.env;
    this.loadServiceAccount =
      loadServiceAccount ?? (() => connectionFromServiceAccount({ env: this.env }));
  }

  config: Versioned<KubernetesConfig> = new Versioned({
    version: 1,
    schema: kubernetesConfigSchema,
  });

  result: Versioned<KubernetesResult> = new Versioned({
    version: 1,
    schema: kubernetesResultSchema,
  });

  aggregatedResult = new VersionedAggregated({
    version: 1,
    fields: kubernetesAggregatedFields,
  });

  mergeResult({
    existing,
    run,
  }: {
    existing: KubernetesAggregatedResult | undefined;
    run: HealthCheckRunForAggregation<KubernetesResult>;
  }): KubernetesAggregatedResult {
    const metadata = run.metadata;
    return {
      avgApiMs: mergeAverage({
        existing: existing?.avgApiMs,
        value: metadata?.apiMs,
      }),
      errorCount: mergeCounter({
        existing: existing?.errorCount,
        increment: metadata?.error !== undefined,
      }),
    };
  }

  protected async connect({
    config,
  }: {
    config: KubernetesConfig;
  }): Promise<ConnectedClient<KubernetesTransportClient>> {
    const connection = await this.resolveConnection({ config });
    const target = new URL(connection.server);
    // SSRF guard on the API server host (cloud metadata and link-local are
    // always refused; a private cluster address is fine, that is the job).
    await resolveAndValidateHost({ host: target.hostname });

    const timings: TransportTimings = {};
    const client: KubernetesTransportClient = {
      exec: (request) =>
        this.get({ connection, request, timeout: config.timeout, timings }),
    };
    return { client, timings, close: async () => {} };
  }

  private async resolveConnection({
    config,
  }: {
    config: KubernetesConfig;
  }): Promise<KubernetesConnection> {
    if (config.authMode === "in-cluster") {
      if (!readInClusterEnabled({ env: this.env })) {
        throw new Error(
          `Authenticating with Checkstack's own service account is disabled. An administrator must set ${IN_CLUSTER_ENV}=true on this instance; otherwise use a kubeconfig.`,
        );
      }
      return this.loadServiceAccount();
    }
    if (!config.kubeconfig?.trim()) {
      throw new Error("No kubeconfig is set for this check");
    }
    return connectionFromKubeconfig({
      yaml: config.kubeconfig,
      context: config.context,
    });
  }

  private async get({
    connection,
    request,
    timeout,
    timings,
  }: {
    connection: KubernetesConnection;
    request: KubernetesRequest;
    timeout: number;
    timings: TransportTimings;
  }): Promise<KubernetesResponse> {
    const url = new URL(`${connection.server}${request.path}`);
    for (const [key, value] of Object.entries(request.query ?? {})) {
      url.searchParams.set(key, value);
    }
    const headers: Record<string, string> = { accept: "application/json" };
    if (connection.token) headers.authorization = `Bearer ${connection.token}`;
    else if (connection.basicAuth) {
      headers.authorization = `Basic ${Buffer.from(
        `${connection.basicAuth.username}:${connection.basicAuth.password}`,
      ).toString("base64")}`;
    }

    const start = performance.now();
    try {
      const response = await this.fetchImpl(url, {
        method: "GET",
        headers,
        signal: AbortSignal.timeout(timeout),
        ...(url.protocol === "https:"
          ? {
              tls: {
                ...(connection.caPem ? { ca: connection.caPem } : {}),
                ...(connection.clientCertPem && connection.clientKeyPem
                  ? { cert: connection.clientCertPem, key: connection.clientKeyPem }
                  : {}),
                rejectUnauthorized: !connection.insecureSkipTlsVerify,
              },
            }
          : {}),
      });
      timings.processingMs = Math.round(performance.now() - start);

      if (response.status === 404) {
        await response.body?.cancel();
        return { statusCode: 404 };
      }
      if (response.status === 401 || response.status === 403) {
        await response.body?.cancel();
        return {
          statusCode: response.status,
          error: `The API server refused the credentials (HTTP ${response.status}). Check the token and its RBAC permissions for ${request.path}`,
        };
      }
      if (!response.ok) {
        await response.body?.cancel();
        return {
          statusCode: response.status,
          error: `The API server answered HTTP ${response.status} for ${request.path}`,
        };
      }
      const text = await response.text();
      if (text.length > MAX_RESPONSE_BYTES) {
        return {
          statusCode: response.status,
          error: "The API server response is too large; narrow the selector",
        };
      }
      const body: unknown = text === "" ? undefined : JSON.parse(text);
      return {
        statusCode: response.status,
        body,
        truncated: hasContinueToken({ body }),
      };
    } catch (error) {
      timings.processingMs = Math.round(performance.now() - start);
      return { statusCode: 0, error: extractErrorMessage(error) };
    }
  }
}

const listMetadataSchema = z.object({
  metadata: z.object({ continue: z.string().optional() }).optional(),
});

function hasContinueToken({ body }: { body: unknown }): boolean {
  const parsed = listMetadataSchema.safeParse(body);
  return parsed.success && Boolean(parsed.data.metadata?.continue);
}
