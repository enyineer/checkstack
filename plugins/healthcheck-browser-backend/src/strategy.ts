import {
  SCREENSHOT_MAX_BYTES_EACH,
  SCREENSHOT_MAX_BYTES_TOTAL,
  SCREENSHOT_MAX_COUNT,
} from "./screenshot-limits";
import tls from "node:tls";
import { z } from "zod";
import {
  resolveOutboundCaIf,
  DEFAULT_EGRESS_DENY_CIDRS,
} from "@checkstack/backend-api";
import { Versioned, migrationChain } from "@checkstack/common";
import { detectSandboxCapabilities } from "@checkstack/backend-api/sandbox";
import {
  HealthCheckStrategyBase,
  VersionedAggregated,
  allowedHostsOf,
  assertAllowedHost,
  aggregatedCounter,
  mergeCounter,
  type ConnectedClient,
  type HealthCheckConnectParams,
  type HealthCheckRunForAggregation,
  type InferAggregatedResult,
  type StrategyReadiness,
  type StrategyTemplate,
} from "@checkstack/healthcheck-backend-api";
import {
  StrategyCategory,
  healthResultSchema,
  healthResultString,
} from "@checkstack/healthcheck-common";
import {
  
  assessBrowserAvailability,
  type BrowserAvailability,
} from "./availability";
import {
  browserStrategyConfigSchema,
  workerOptionsFor,
  type BrowserStrategyConfig,
} from "./config";
import {
  BrowserUnavailableError,
  executeBrowserRun,
  type BrowserRunRequest,
} from "./execute";
import { createSandboxedAttemptRunner, type AttemptRunner } from "./sandbox-runner";
import { Semaphore } from "./semaphore";
import { browserTransportPlugin, type BrowserTransportClient } from "./transport-client";
import { TRACKER_BLOCKLIST } from "./worker/domain-block";

/** Default number of browsers one node runs at once. */
export const DEFAULT_BROWSER_CONCURRENCY = 2;
export const BROWSER_CONCURRENCY_ENV = "CHECKSTACK_BROWSER_MAX_CONCURRENCY";

/** The limit from the environment, or the default for an unset / invalid value. */
export function resolveBrowserConcurrency({
  env = process.env,
}: {
  env?: Record<string, string | undefined>;
} = {}): number {
  const parsed = Number(env[BROWSER_CONCURRENCY_ENV]);
  return Number.isInteger(parsed) && parsed >= 1 && parsed <= 32
    ? parsed
    : DEFAULT_BROWSER_CONCURRENCY;
}

const browserResultMetadataSchema = healthResultSchema({
  error: healthResultString({
    "x-chart-type": "status",
    "x-chart-label": "Error",
    "x-anomaly-enabled": false,
  }).optional(),
});

type BrowserResultMetadata = z.infer<typeof browserResultMetadataSchema>;

const browserAggregatedFields = {
  errorCount: aggregatedCounter({
    "x-chart-type": "counter",
    "x-chart-label": "Errors",
    "x-chart-priority": 90,
    "x-chart-good-direction": "down",
    "x-anomaly-enabled": false,
  }),
};

type BrowserAggregatedResult = InferAggregatedResult<typeof browserAggregatedFields>;

export interface BrowserStrategyDeps {
  /** Capabilities and executable lookup. Injectable for tests. */
  assess?: () => BrowserAvailability;
  /** Builds the attempt runner of one run. Defaults to the sandboxed runner. */
  createRunner?: (input: { denyCidrs: readonly string[] }) => AttemptRunner;
  /** The CA certificates to trust besides the system roots. */
  resolveExtraCertificates?: (input: { trust: boolean }) => Promise<string[]>;
  semaphore?: Semaphore;
}

/** The Checkstack-added certificates (the trust list minus the system roots). */
async function resolveExtraCertificates({
  trust,
}: {
  trust: boolean;
}): Promise<string[]> {
  const all = await resolveOutboundCaIf({ trust });
  if (all === undefined) return [];
  const system = new Set(tls.rootCertificates.map((pem) => pem.trim()));
  return all.filter((pem) => !system.has(pem.trim()));
}

export class BrowserHealthCheckStrategy extends HealthCheckStrategyBase<
  BrowserStrategyConfig,
  BrowserTransportClient,
  BrowserResultMetadata,
  typeof browserAggregatedFields
> {
  id = "browser";
  transport = browserTransportPlugin;
  label = "Browser";
  description =
    "Open a real browser, click through a flow and check what the page shows";
  category = StrategyCategory.APPLICATION;
  connectionIsTheCheck = false;
  example = "the steps to sign in";
  /**
   * A browser run is heavy (hundreds of MB, several cores): it is admitted to
   * the single-flight lane so a slice never stacks runs, and each node caps how
   * many browsers run at once.
   */
  capabilities = { satellite: true, egress: true, heavy: true };
  setupInstructions =
    "Browser checks run in Chromium inside Checkstack's script sandbox. Run Checkstack from the `checkstack-browser` image (and satellites from `checkstack-satellite-browser`); a node without a browser reports why instead of failing silently. See the browser checks guide for the container settings.";
  templates: ReadonlyArray<StrategyTemplate> = [
    {
      id: "browser-flow",
      label: "Browser flow",
      description:
        "Open a page in a real browser, click through a flow and check what it shows.",
      icon: "AppWindow",
      featuredOrder: 4,
      collectors: [{ collectorId: "healthcheck-browser.flow" }],
    },
  ];

  config: Versioned<BrowserStrategyConfig> = new Versioned({
    version: 1,
    schema: browserStrategyConfigSchema,
    migrations: migrationChain<z.input<typeof browserStrategyConfigSchema>>({
      examples: [{ timeout: 30_000 }],
    }),
  });

  result: Versioned<BrowserResultMetadata> = new Versioned({
    version: 1,
    schema: browserResultMetadataSchema,
    migrations: migrationChain<z.input<typeof browserResultMetadataSchema>>(),
  });

  aggregatedResult = new VersionedAggregated({
    version: 1,
    fields: browserAggregatedFields,
  });

  private readonly semaphore: Semaphore;
  private readonly assess: () => BrowserAvailability;
  private readonly createRunner: (input: { denyCidrs: readonly string[] }) => AttemptRunner;
  private readonly resolveCertificates: (input: { trust: boolean }) => Promise<string[]>;

  constructor(deps: BrowserStrategyDeps = {}) {
    super();
    this.semaphore = deps.semaphore ?? new Semaphore(resolveBrowserConcurrency());
    this.assess =
      deps.assess ??
      (() => assessBrowserAvailability({ caps: detectSandboxCapabilities() }));
    this.createRunner =
      deps.createRunner ??
      (({ denyCidrs }) => createSandboxedAttemptRunner({ denyCidrs }));
    this.resolveCertificates = deps.resolveExtraCertificates ?? resolveExtraCertificates;
  }

  /**
   * Whether this node can run browser checks. The platform shows the reason in
   * the strategy list and a run on an unready node fails with the same words,
   * so a missing browser is never a silent failure.
   */
  readiness(): StrategyReadiness {
    const verdict = this.assess();
    return verdict.available
      ? { ready: true }
      : {
          ready: false,
          code: verdict.code === "no-browser" ? "missing" : "unsafe",
          needs: "browser",
          reason: verdict.reason,
        };
  }

  /** The operator-facing explanation (images, env vars) for the start-up log. */
  readinessDetail(): string | undefined {
    const verdict = this.assess();
    return verdict.available ? undefined : verdict.detail;
  }

  protected async connect({
    config,
    signal,
  }: HealthCheckConnectParams<BrowserStrategyConfig>): Promise<
    ConnectedClient<BrowserTransportClient>
  > {
    const availability = this.assess();
    if (!availability.available) {
      throw new BrowserUnavailableError(availability.reason);
    }
    const certificates = await this.resolveCertificates({
      trust: config.trustCheckstackCertificates,
    });
    const denyCidrs = [
      ...DEFAULT_EGRESS_DENY_CIDRS,
      ...(config.egressDenyCidrs ?? []),
    ];
    const options = {
      ...workerOptionsFor({ config, blocklist: TRACKER_BLOCKLIST }),
      screenshots: {
        mode: config.screenshots,
        maxBytesEach: SCREENSHOT_MAX_BYTES_EACH,
        maxBytesTotal: SCREENSHOT_MAX_BYTES_TOTAL,
        maxCount: SCREENSHOT_MAX_COUNT,
      },
      ...(config.proxyUrl && config.proxyUrl.trim().length > 0
        ? {
            proxy: {
              server: config.proxyUrl.trim(),
              ...(config.proxyUsername ? { username: config.proxyUsername } : {}),
              ...(config.proxyPassword ? { password: config.proxyPassword } : {}),
            },
          }
        : {}),
    };
    const allowedHosts = allowedHostsOf({ config });
    const client: BrowserTransportClient = {
      exec: async (request: BrowserRunRequest) => {
        // The steps arrive rendered; the engine cannot see their addresses.
        for (const step of request.steps) {
          if (step.type === "goto") {
            assertAllowedHost({ allowedHosts, address: step.url });
          }
        }
        return executeBrowserRun({
          request,
          timeoutMs: config.timeout,
          options,
          executablePath: availability.executablePath,
          caCertificates: certificates,
          createRunner: () => this.createRunner({ denyCidrs }),
          semaphore: this.semaphore,
          retryOnFailure: config.retryOnFailure,
          signal,
        });
      },
    };
    return {
      client,
      close: async () => {
        // Each run owns its sandbox and removes it; there is no connection to close.
      },
    };
  }

  mergeResult({
    existing,
    run,
  }: {
    existing: BrowserAggregatedResult | undefined;
    run: HealthCheckRunForAggregation<BrowserResultMetadata>;
  }): BrowserAggregatedResult {
    return {
      errorCount: mergeCounter({
        existing: existing?.errorCount,
        increment: !!run.metadata?.error,
      }),
    };
  }
}



export {BROWSER_EXECUTABLE_ENV} from "./availability";