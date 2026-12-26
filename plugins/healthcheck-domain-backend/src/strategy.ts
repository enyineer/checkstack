import { z } from "zod";
import { createGuardedFetch, MAX_URL_CHARS } from "@checkstack/backend-api";
import type { CacheProvider } from "@checkstack/cache-api";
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
} from "@checkstack/healthcheck-backend-api";
import {
  healthResultNumber,
  healthResultSchema,
  healthResultString,
  StrategyCategory,
} from "@checkstack/healthcheck-common";
import {
  extractErrorMessage,
  Versioned,
  configString,
  type Logger,
} from "@checkstack/common";
import {
  domainTransportPlugin,
  type DomainLookupRequest,
  type DomainLookupResult,
  type DomainTransportClient,
} from "./transport-client";
import {
  IANA_BOOTSTRAP_URL,
  bootstrapSchema,
  daysUntil,
  findRdapBaseUrl,
  indexBootstrap,
  normalizeDomain,
  parseRdapDomain,
  rdapDomainSchema,
  rdapDomainUrl,
  type ParsedDomain,
} from "./rdap";

// ============================================================================
// SCHEMAS
// ============================================================================

/**
 * Strategy config. RDAP needs no credentials; the one optional setting points
 * the lookup at a specific RDAP server instead of the IANA bootstrap, for a
 * registry that is not in the bootstrap (some private TLDs) or for a mirror.
 */
export const domainConfigSchema = baseStrategyConfigSchema.extend({
  rdapServerUrl: configString({ "x-destination": true, "x-placeholder": "https://rdap.example.net/" })
    .max(MAX_URL_CHARS)
    .optional()
    .describe(
      "RDAP server base URL to ask instead of finding it through IANA's bootstrap registry, e.g. https://rdap.example.net/. Leave empty for the normal lookup.",
    )
    .meta({ title: "RDAP server" }),
});

export type DomainConfig = z.infer<typeof domainConfigSchema>;

const domainResultSchema = healthResultSchema({
  lookupMs: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "Lookup time",
    "x-chart-unit": "ms",
    "x-chart-good-direction": "down",
    "x-chart-priority": 10,
    "x-anomaly-enabled": false,
  }),
  error: healthResultString({
    "x-chart-type": "status",
    "x-chart-label": "Error",
    "x-anomaly-enabled": false,
  }).optional(),
});

type DomainResult = z.infer<typeof domainResultSchema>;

const domainAggregatedFields = {
  avgLookupMs: aggregatedAverage({
    "x-chart-type": "line",
    "x-chart-label": "Avg lookup time",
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

type DomainAggregatedResult = InferAggregatedResult<typeof domainAggregatedFields>;

// ============================================================================
// CACHE
// ============================================================================

/** The IANA bootstrap changes a few times a year. */
export const BOOTSTRAP_TTL_MS = 24 * 60 * 60 * 1000;
/**
 * A registered domain's expiry moves only on renewal, so an answer is reused
 * for hours: one registry request per domain per window, however many checks,
 * environments or pods ask. RDAP servers rate-limit, so this also keeps the
 * monitor a polite client.
 */
export const DOMAIN_TTL_MS = 6 * 60 * 60 * 1000;
/** "Not registered" is re-checked sooner: a registration should show quickly. */
export const UNREGISTERED_TTL_MS = 15 * 60 * 1000;

const cachedDomainSchema = z.object({
  registered: z.boolean(),
  parsed: z
    .object({
      expiresAt: z.string().optional(),
      registeredAt: z.string().optional(),
      lastChangedAt: z.string().optional(),
      registrar: z.string().optional(),
      statuses: z.array(z.string()),
      nameservers: z.array(z.string()),
    })
    .optional(),
  rdapServer: z.string(),
});

type CachedDomain = z.infer<typeof cachedDomainSchema>;

const cachedBootstrapSchema = z.record(z.string(), z.array(z.string()));

// ============================================================================
// STRATEGY
// ============================================================================

export interface DomainStrategyOptions {
  logger: Logger;
  /**
   * The shared platform cache (Redis when distributed). Optional so the
   * strategy still works without one; every lookup then hits the registry.
   */
  cache?: CacheProvider;
  /** Injected for tests; defaults to the SSRF-guarded fetch. */
  fetchImpl?: typeof fetch;
  /** The bootstrap registry URL; defaults to IANA's. Overridable for tests. */
  bootstrapUrl?: string;
}

/** The registry's answer, or why there is none. */
type RegistryAnswer =
  | { kind: "answer"; domain: CachedDomain }
  | { kind: "failure"; message: string };

export class DomainHealthCheckStrategy extends HealthCheckStrategyBase<
  DomainConfig,
  DomainTransportClient,
  DomainResult,
  typeof domainAggregatedFields
> {
  id = "domain";
  transport = domainTransportPlugin;
  label = "Domain expiry";
  description =
    "Look up a domain's registration (RDAP) and check how long until it expires";
  category = StrategyCategory.NETWORKING;
  connectionIsTheCheck = false;
  example = "a domain name";
  // RDAP data is the same from anywhere, and the lookups share the central
  // cache, so there is nothing to gain from running this on a satellite.
  capabilities = { satellite: false, egress: true };
  /** Starting points shown as type chips in the health-check editor. */
  templates: ReadonlyArray<StrategyTemplate> = [
    {
      id: "domain-expiry",
      label: "Domain expiry",
      description: "Warn before a domain registration runs out.",
      icon: "CalendarClock",
      collectors: [{ collectorId: "healthcheck-domain.expiry" }],
    },
  ];

  private readonly cache?: CacheProvider;
  private readonly fetchImpl: typeof fetch;
  private readonly bootstrapUrl: string;

  constructor({ logger, cache, fetchImpl, bootstrapUrl }: DomainStrategyOptions) {
    super();
    this.cache = cache;
    this.bootstrapUrl = bootstrapUrl ?? IANA_BOOTSTRAP_URL;
    this.fetchImpl = fetchImpl ?? createGuardedFetch({ logger });
  }

  config: Versioned<DomainConfig> = new Versioned({
    version: 1,
    schema: domainConfigSchema,
  });

  result: Versioned<DomainResult> = new Versioned({
    version: 1,
    schema: domainResultSchema,
  });

  aggregatedResult = new VersionedAggregated({
    version: 1,
    fields: domainAggregatedFields,
  });

  mergeResult({
    existing,
    run,
  }: {
    existing: DomainAggregatedResult | undefined;
    run: HealthCheckRunForAggregation<DomainResult>;
  }): DomainAggregatedResult {
    const metadata = run.metadata;
    return {
      avgLookupMs: mergeAverage({
        existing: existing?.avgLookupMs,
        value: metadata?.lookupMs,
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
    config: DomainConfig;
  }): Promise<ConnectedClient<DomainTransportClient>> {
    const client: DomainTransportClient = {
      exec: (request: DomainLookupRequest) =>
        this.lookup({ request, config }),
    };
    return { client, close: async () => {} };
  }

  // --------------------------------------------------------------------------

  private async lookup({
    request,
    config,
  }: {
    request: DomainLookupRequest;
    config: DomainConfig;
  }): Promise<DomainLookupResult> {
    const domain = normalizeDomain({ input: request.domain });
    if (!domain) {
      return failure({
        message: `"${request.domain}" is not a valid domain name`,
      });
    }

    try {
      const baseUrl = config.rdapServerUrl?.trim()
        ? config.rdapServerUrl.trim()
        : await this.resolveRdapServer({ domain, timeout: config.timeout });
      if (baseUrl === undefined) {
        return failure({
          message: `No RDAP service is published for the TLD of ${domain}. Set an RDAP server in the check's settings if the registry runs one.`,
        });
      }

      const cacheKey = `domain:${domain}:${baseUrl}`;
      const cached = await this.readCache({
        key: cacheKey,
        schema: cachedDomainSchema,
      });
      if (cached) return toResult({ cached: true, entry: cached });

      const answer = await this.askRegistry({
        domain,
        baseUrl,
        timeout: config.timeout,
      });
      if (answer.kind === "failure") return failure({ message: answer.message });

      await this.cache?.set({
        key: cacheKey,
        value: answer.domain,
        ttlMs: answer.domain.registered ? DOMAIN_TTL_MS : UNREGISTERED_TTL_MS,
      });
      return toResult({ cached: false, entry: answer.domain });
    } catch (error) {
      // Timeouts, DNS failures, refused connections and SSRF-guard refusals:
      // no answer arrived.
      return failure({ message: extractErrorMessage(error) });
    }
  }

  private async readCache<TSchema extends z.ZodType>({
    key,
    schema,
  }: {
    key: string;
    schema: TSchema;
  }): Promise<z.infer<TSchema> | undefined> {
    if (!this.cache) return undefined;
    const raw = await this.cache.get<unknown>({ key });
    const parsed = schema.safeParse(raw);
    return parsed.success ? parsed.data : undefined;
  }

  /** TLD -> RDAP base URL through the (cached) IANA bootstrap. */
  private async resolveRdapServer({
    domain,
    timeout,
  }: {
    domain: string;
    timeout: number;
  }): Promise<string | undefined> {
    const bootstrapKey = "bootstrap";
    let index = await this.readCache({
      key: bootstrapKey,
      schema: cachedBootstrapSchema,
    });
    if (!index) {
      const response = await this.fetchImpl(this.bootstrapUrl, {
        headers: { accept: "application/json" },
        signal: AbortSignal.timeout(timeout),
      });
      if (!response.ok) {
        throw new Error(
          `The IANA RDAP bootstrap registry answered HTTP ${response.status}`,
        );
      }
      const parsed = bootstrapSchema.safeParse(await response.json());
      if (!parsed.success) {
        throw new Error("The IANA RDAP bootstrap registry returned an unexpected document");
      }
      index = indexBootstrap({ bootstrap: parsed.data });
      await this.cache?.set({
        key: bootstrapKey,
        value: index,
        ttlMs: BOOTSTRAP_TTL_MS,
      });
    }
    return findRdapBaseUrl({ index, domain });
  }

  private async askRegistry({
    domain,
    baseUrl,
    timeout,
  }: {
    domain: string;
    baseUrl: string;
    timeout: number;
  }): Promise<RegistryAnswer> {
    const response = await this.fetchImpl(rdapDomainUrl({ baseUrl, domain }), {
      headers: { accept: "application/rdap+json, application/json" },
      signal: AbortSignal.timeout(timeout),
    });

    // 404: the registry says the domain does not exist. That is an ANSWER.
    if (response.status === 404) {
      return {
        kind: "answer",
        domain: { registered: false, rdapServer: baseUrl },
      };
    }
    if (response.status === 429) {
      return {
        kind: "failure",
        message: `The RDAP server ${baseUrl} is rate limiting requests (HTTP 429)`,
      };
    }
    if (!response.ok) {
      return {
        kind: "failure",
        message: `The RDAP server ${baseUrl} answered HTTP ${response.status}`,
      };
    }

    const parsed = rdapDomainSchema.safeParse(await response.json());
    if (!parsed.success) {
      return {
        kind: "failure",
        message: `The RDAP server ${baseUrl} returned an unexpected document`,
      };
    }
    return {
      kind: "answer",
      domain: {
        registered: true,
        parsed: parseRdapDomain({ domain: parsed.data }),
        rdapServer: baseUrl,
      },
    };
  }
}

function failure({ message }: { message: string }): DomainLookupResult {
  return {
    registered: false,
    statuses: [],
    nameservers: [],
    cached: false,
    error: message,
  };
}

function toResult({
  entry,
  cached,
}: {
  entry: CachedDomain;
  cached: boolean;
}): DomainLookupResult {
  const parsed: ParsedDomain | undefined = entry.parsed;
  return {
    registered: entry.registered,
    ...(parsed?.expiresAt
      ? {
          expiresAt: parsed.expiresAt,
          // Computed now, not cached: it moves every day.
          daysRemaining: daysUntil({ expiresAt: parsed.expiresAt }),
        }
      : {}),
    ...(parsed?.registeredAt ? { registeredAt: parsed.registeredAt } : {}),
    ...(parsed?.lastChangedAt ? { lastChangedAt: parsed.lastChangedAt } : {}),
    ...(parsed?.registrar ? { registrar: parsed.registrar } : {}),
    statuses: parsed?.statuses ?? [],
    nameservers: parsed?.nameservers ?? [],
    rdapServer: entry.rdapServer,
    cached,
  };
}
