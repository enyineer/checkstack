import { z } from "zod";
import * as dns from "node:dns/promises";
import { MAX_HOSTNAME_CHARS } from "@checkstack/backend-api";
import {
  HealthCheckStrategyBase,
  HealthCheckRunForAggregation,
  VersionedAggregated,
  aggregatedCounter,
  aggregatedAverage,
  mergeAverage,
  mergeCounter,
  type ConnectedClient,
  type TransportTimings,
  type InferAggregatedResult,
  baseStrategyConfigSchema,
  type StrategyTemplate,
} from "@checkstack/healthcheck-backend-api";
import {
  healthResultNumber,
  healthResultString,
  healthResultArray,
  healthResultSchema,
  StrategyCategory,
} from "@checkstack/healthcheck-common";
import {
  dnsTransportPlugin,
  type DnsTransportClient,
  type DnsLookupRequest,
  type DnsLookupResult,
  type DnsNameserverAnswer,
  type DnsRecordType,
} from "./transport-client";
import {
  formatServerAddress,
  parseServerAddress,
  queryDns,
  resolveServer,
  toReverseName,
  type DnsServerAddress,
  type RawDnsQuery,
} from "./dns-wire";
import {
  extractErrorMessage,
  Versioned,
  configString,
  migrationChain,
} from "@checkstack/common";

// ============================================================================
// SCHEMAS
// ============================================================================

/**
 * Configuration schema for DNS health checks.
 * Resolver configuration only - action params moved to LookupCollector.
 */
export const dnsConfigSchema = baseStrategyConfigSchema.extend({
  // Templatable: supports `{{ environment.nameserver }}` so one config covers N
  // environments. Optional - an empty render (no nameserver for this
  // environment) falls back to the system default resolver, so no post-render
  // presence guard is needed.
  nameserver: configString({ "x-templatable": true })
    .max(MAX_HOSTNAME_CHARS)
    .optional()
    .describe(
      "Name server to ask, as host or host:port. Empty asks the system default.",
    )
    .meta({ title: "Name server" }),
});

export type DnsConfig = z.infer<typeof dnsConfigSchema>;

// The migrate input is `unknown` per the versioning chain, so narrowing is
// done with `typeof`/`in` guards (no casts).

/** Type guard: the migrate input is a plain object whose keys can be probed. */
function isRecord(data: unknown): data is Record<string, unknown> {
  return typeof data === "object" && data !== null;
}

/** A genuine v1 config blob: still carries `hostname` / `recordType`. */
type DnsConfigV1 = Record<string, unknown> &
  ({ hostname: unknown } | { recordType: unknown });

/** The stored v1 config: a genuine v1 blob or one already in the v2 shape. */
type DnsConfigStoredV1 = DnsConfigV1 | z.input<typeof dnsConfigSchema>;

function isDnsConfigV1(data: DnsConfigStoredV1): data is DnsConfigV1 {
  return isRecord(data) && ("hostname" in data || "recordType" in data);
}

/** Read a numeric `timeout` field from a legacy/current config blob. */
function readTimeout(data: unknown): number | undefined {
  if (!isRecord(data)) return undefined;
  const value = data.timeout;
  return typeof value === "number" ? value : undefined;
}

/** Read an optional string `nameserver` field from a config blob. */
function readNameserver(data: unknown): string | undefined {
  if (!isRecord(data)) return undefined;
  const value = data.nameserver;
  return typeof value === "string" ? value : undefined;
}

/**
 * Per-run result metadata.
 */
const dnsResultSchema = healthResultSchema({
  resolvedValues: healthResultArray({
    "x-chart-type": "text",
    "x-chart-label": "Resolved values",
    "x-chart-priority": 50,
    "x-anomaly-enabled": false,
  }),
  recordCount: healthResultNumber({
    "x-chart-type": "counter",
    "x-chart-label": "Record count",
    "x-chart-priority": 90,
    // Off by default: the number of records a name returns legitimately
    // varies run to run (round-robin A sets, CDN rotation, MX/NS changes),
    // so a learned baseline over it produces alert fatigue rather than real
    // problems. Failed lookups are already covered by failure/error counts.
    // Still chartable; users can opt in for names they know are fixed-size.
    "x-anomaly-enabled": false,
  }),
  resolutionTimeMs: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "Resolution time",
    "x-chart-unit": "ms",
    "x-chart-priority": 10,
    // Latency is a stable, baseline-able signal. Err wider and debounce so a
    // single slow lookup does not page; floors keep fast resolvers from
    // alerting on small absolute jitter.
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "lower-is-better",
    "x-anomaly-sensitivity": 2,
    "x-anomaly-confirmation-window": 3,
    "x-anomaly-min-absolute-delta": 50,
    "x-anomaly-min-relative-delta": 0.5,
  }),
  error: healthResultString({
    "x-chart-type": "status",
    "x-chart-label": "Error",
    "x-anomaly-enabled": false,
  }).optional(),
});

type DnsResult = z.infer<typeof dnsResultSchema>;

/** Aggregated field definitions for bucket merging */
const dnsAggregatedFields = {
  avgResolutionTime: aggregatedAverage({
    "x-chart-type": "line",
    "x-chart-label": "Avg resolution time",
    "x-chart-unit": "ms",
    "x-chart-priority": 10,
    // Bucket-averaged latency. Wider band plus debounce keeps a single slow
    // bucket from paging; floors avoid alerting on small absolute drift.
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "lower-is-better",
    "x-anomaly-sensitivity": 2,
    "x-anomaly-confirmation-window": 3,
    "x-anomaly-min-absolute-delta": 50,
    "x-anomaly-min-relative-delta": 0.5,
  }),
  failureCount: aggregatedCounter({
    "x-chart-type": "counter",
    "x-chart-label": "Failures",
    "x-chart-priority": 20,
    // Failed lookups per bucket map to a real availability problem. Debounce
    // a single bucket and require at least one failure above baseline so
    // healthy buckets stay quiet.
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "lower-is-better",
    "x-anomaly-confirmation-window": 3,
    "x-anomaly-min-absolute-delta": 1,
  }),
  errorCount: aggregatedCounter({
    "x-chart-type": "counter",
    "x-chart-label": "Errors",
    "x-chart-priority": 30,
    // Resolver errors per bucket map to a real problem. Debounce a single
    // bucket and require at least one error above baseline.
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "lower-is-better",
    "x-anomaly-confirmation-window": 3,
    "x-anomaly-min-absolute-delta": 1,
  }),
};

type DnsAggregatedResult = InferAggregatedResult<typeof dnsAggregatedFields>;

// ============================================================================
// RESOLVER INTERFACE (for testability)
// ============================================================================

export interface DnsResolver {
  setServers(servers: string[]): void;
  /** The servers in use (optional so a test double can omit it). */
  getServers?(): string[];
  resolve4(hostname: string): Promise<string[]>;
  resolve6(hostname: string): Promise<string[]>;
  resolveCname(hostname: string): Promise<string[]>;
  resolveMx(
    hostname: string,
  ): Promise<{ priority: number; exchange: string }[]>;
  resolveTxt(hostname: string): Promise<string[][]>;
  resolveNs(hostname: string): Promise<string[]>;
  resolveSoa(hostname: string): Promise<{
    nsname: string;
    hostmaster: string;
    serial: number;
    refresh: number;
    retry: number;
    expire: number;
    minttl: number;
  }>;
  resolveSrv(hostname: string): Promise<
    { priority: number; weight: number; port: number; name: string }[]
  >;
  resolveCaa(hostname: string): Promise<
    { critical: number; issue?: string; issuewild?: string; iodef?: string }[]
  >;
  resolvePtr(hostname: string): Promise<string[]>;
}

export type ResolverFactory = () => DnsResolver;

// Default factory using Node.js dns module
const defaultResolverFactory: ResolverFactory = () => new dns.Resolver();

// ============================================================================
// STRATEGY
// ============================================================================

/**
 * c-ares reports both NXDOMAIN and NODATA (name exists, no record of this
 * type) as `ENOTFOUND`/`ENODATA`. Those are completed lookups; everything else
 * (`ETIMEOUT`, `ECONNREFUSED`, `ESERVFAIL`, ...) means no usable answer.
 */
export function isNoRecordsAnswer(error: unknown): boolean {
  if (typeof error !== "object" || error === null || !("code" in error)) {
    return false;
  }
  return error.code === "ENOTFOUND" || error.code === "ENODATA";
}

export class DnsHealthCheckStrategy extends HealthCheckStrategyBase<
  DnsConfig,
  DnsTransportClient,
  DnsResult,
  typeof dnsAggregatedFields
> {
  id = "dns";
  transport = dnsTransportPlugin;
  label = "DNS";
  description = "Look up DNS records and check the answers";
  category = StrategyCategory.NETWORKING;
  connectionIsTheCheck = false;
  example = "a DNS record";
  /** Starting points shown as type chips in the health-check editor. */
  templates: ReadonlyArray<StrategyTemplate> = [
    {
      id: "dns",
      label: "DNS lookup",
      description: "Resolve a DNS record and check the answer.",
      icon: "Search",
      collectors: [{ collectorId: "healthcheck-dns.lookup" }],
    },
    {
      id: "dns-consistency",
      label: "Nameserver consistency",
      description: "Ask every authoritative nameserver and check they agree.",
      icon: "GitCompare",
      collectors: [{ collectorId: "healthcheck-dns.consistency" }],
    },
  ];

  private resolverFactory: ResolverFactory;
  private rawQuery: RawDnsQuery;

  constructor(
    resolverFactory: ResolverFactory = defaultResolverFactory,
    rawQuery: RawDnsQuery = queryDns,
  ) {
    super();
    this.resolverFactory = resolverFactory;
    this.rawQuery = rawQuery;
  }

  config: Versioned<DnsConfig> = new Versioned({
    version: 2,
    schema: dnsConfigSchema,
    migrations: migrationChain<DnsConfigStoredV1>({
      examples: [{ hostname: "example.com", recordType: "A", timeout: 5000 }],
    }).step({
      fromVersion: 1,
      toVersion: 2,
      description: "Remove hostname/recordType (moved to LookupCollector)",
      // IDEMPOTENT: only a genuine v1 blob still carries hostname/recordType.
      // An already-v2 blob (`{ nameserver?, timeout }`) passes through.
      migrate: (data) => {
        if (isDnsConfigV1(data)) {
          return {
            nameserver: readNameserver(data),
            timeout: readTimeout(data),
          };
        }
        return data;
      },
    }),
  });

  result: Versioned<DnsResult> = new Versioned({
    version: 2,
    schema: dnsResultSchema,
    migrations: migrationChain<z.input<typeof dnsResultSchema>>().step({
      fromVersion: 1,
      toVersion: 2,
      description: "Migrate to createClient pattern (no result changes)",
      migrate: (data) => data,
    }),
  });

  aggregatedResult = new VersionedAggregated({
    version: 1,
    fields: dnsAggregatedFields,
  });

  mergeResult({
    existing,
    run,
  }: {
    existing: DnsAggregatedResult | undefined;
    run: HealthCheckRunForAggregation<DnsResult>;
  }): DnsAggregatedResult {
    const metadata = run.metadata;

    // Merge resolution time average
    const avgResolutionTime = mergeAverage({
      existing: existing?.avgResolutionTime,
      value: metadata?.resolutionTimeMs,
    });

    // Merge failure count
    const isFailure = metadata?.recordCount === 0;
    const failureCount = mergeCounter({
      existing: existing?.failureCount,
      increment: isFailure,
    });

    // Merge error count
    const hasError = metadata?.error !== undefined;
    const errorCount = mergeCounter({
      existing: existing?.errorCount,
      increment: hasError,
    });

    return { avgResolutionTime, failureCount, errorCount };
  }

  protected async connect({
    config: validatedConfig,
  }: {
    config: DnsConfig;
  }): Promise<ConnectedClient<DnsTransportClient>> {
    const connectionNameserver = validatedConfig.nameserver?.trim();
    const resolver = await this.resolverFor({
      nameserver: connectionNameserver,
      timeout: validatedConfig.timeout,
    });

    // Mutable holder: the DNS lookup happens per-exec (no persistent
    // connection), so the resolution time is measured there and surfaced as
    // the `dnsMs` phase for the executor (last-request-wins).
    const timings: TransportTimings = {};

    const client: DnsTransportClient = {
      exec: async (request: DnsLookupRequest): Promise<DnsLookupResult> => {
        const timeout = validatedConfig.timeout;
        const timeoutPromise = new Promise<never>((_, reject) =>
          setTimeout(
            () => reject(new Error("DNS resolution timeout")),
            timeout,
          ),
        );

        const start = performance.now();
        try {
          const work =
            request.action === "consistency"
              ? this.checkConsistency({ resolver, request, timeout })
              : this.lookup({
                  resolver,
                  request,
                  timeout,
                  nameserver: connectionNameserver,
                });

          const result = await Promise.race([work, timeoutPromise]);
          timings.dnsMs = Math.max(0, Math.round(performance.now() - start));
          return result;
        } catch (error) {
          // A failed lookup still took time; record it so a slow-then-failing
          // resolver still surfaces a DNS phase.
          timings.dnsMs = Math.max(0, Math.round(performance.now() - start));
          // NXDOMAIN / NODATA is an ANSWER from the name server ("no such
          // record"), so the probe completed: expose it as an empty result the
          // user asserts on (recordCount equals 0), never as a transport error.
          if (isNoRecordsAnswer(error)) {
            return { values: [] };
          }
          return {
            values: [],
            error: extractErrorMessage(error),
          };
        }
      },
    };

    return {
      client,
      timings,
      close: async () => {
        // DNS resolver is stateless, nothing to close
      },
    };
  }

  /** A resolver that asks `nameserver`, or the system default when there is none. */
  private async resolverFor({
    nameserver,
    timeout,
  }: {
    nameserver: string | undefined;
    timeout: number;
  }): Promise<DnsResolver> {
    const resolver = this.resolverFactory();
    if (nameserver) {
      // `setServers` only takes addresses.
      const server = await resolveServer({
        server: parseServerAddress({ value: nameserver }),
        timeoutMs: timeout,
      });
      resolver.setServers([formatServerAddress({ server })]);
    }
    return resolver;
  }

  private async lookup({
    resolver: connectionResolver,
    request,
    timeout,
    nameserver: connectionNameserver,
  }: {
    resolver: DnsResolver;
    request: DnsLookupRequest;
    timeout: number;
    nameserver: string | undefined;
  }): Promise<DnsLookupResult> {
    const nameserver = request.nameserver ?? connectionNameserver;
    const resolver =
      request.nameserver === undefined
        ? connectionResolver
        : await this.resolverFor({ nameserver: request.nameserver, timeout });
    const hostname =
      request.recordType === "PTR"
        ? (toReverseName({ address: request.hostname }) ?? request.hostname)
        : request.hostname;
    const values = await this.resolveRecords({
      resolver,
      hostname,
      recordType: request.recordType,
    });
    if (!request.dnssec) return { values };

    // The resolver's own verdict, from the response header: `node:dns` never
    // exposes header flags, so ask once more on the wire. AD is only as
    // trustworthy as the path to the resolver (see the docs page).
    const server = this.resolverAddress({ nameserver, resolver });
    const answer = await this.rawQuery({
      server,
      name: hostname,
      type: request.recordType,
      recursionDesired: true,
      dnssec: true,
      timeoutMs: timeout,
    });
    return { values, authenticatedData: answer.authenticatedData };
  }

  /** The resolver a DNSSEC probe talks to: the configured one or the first system server. */
  private resolverAddress({
    nameserver,
    resolver,
  }: {
    nameserver: string | undefined;
    resolver: DnsResolver;
  }): DnsServerAddress {
    if (nameserver) return parseServerAddress({ value: nameserver });
    const system = resolver.getServers?.()[0];
    if (!system) {
      throw new Error("No DNS resolver is configured for the DNSSEC check");
    }
    return parseServerAddress({ value: system });
  }

  /**
   * Ask every authoritative nameserver of the zone for the same record, with
   * recursion off, and report each answer. An unreachable server is recorded
   * on its own row; only when NO server could be asked is the probe a
   * transport failure.
   */
  private async checkConsistency({
    resolver,
    request,
    timeout,
  }: {
    resolver: DnsResolver;
    request: DnsLookupRequest;
    timeout: number;
  }): Promise<DnsLookupResult> {
    const targets = request.nameservers?.length
      ? { zone: request.zone ?? request.hostname, servers: request.nameservers.map((value) => ({ nameserver: value, address: value })) }
      : await this.discoverNameservers({ resolver, request });

    const hostname =
      request.recordType === "PTR"
        ? (toReverseName({ address: request.hostname }) ?? request.hostname)
        : request.hostname;

    // Each server gets less time than the whole check, so one dead server is
    // recorded as unreachable instead of timing out the entire probe.
    const serverTimeout = Math.max(200, Math.floor(timeout * 0.7));
    const answers = await Promise.all(
      targets.servers.map(
        async ({ nameserver, address }): Promise<DnsNameserverAnswer> => {
          try {
            const answer = await this.rawQuery({
              server: parseServerAddress({ value: address }),
              name: hostname,
              type: request.recordType,
              recursionDesired: false,
              dnssec: false,
              timeoutMs: serverTimeout,
            });
            return {
              nameserver,
              address,
              values: answer.values.toSorted(),
              rcode: answer.rcode,
              authoritative: answer.authoritative,
              responseMs: answer.responseMs,
            };
          } catch (error) {
            return {
              nameserver,
              address,
              values: [],
              error: extractErrorMessage(error),
            };
          }
        },
      ),
    );

    if (answers.length > 0 && answers.every((answer) => answer.error)) {
      throw new Error(
        `No authoritative nameserver of ${targets.zone} answered: ${answers
          .map((answer) => `${answer.nameserver}: ${answer.error}`)
          .join("; ")}`,
      );
    }

    return {
      values: [],
      consistency: { zone: targets.zone, nameservers: answers },
    };
  }

  /**
   * Find the zone's NS records by walking up from the hostname (the zone apex
   * is the first label sequence that has NS records), then resolve each NS
   * name to its IPv4 addresses (IPv6 only when a server has no IPv4).
   */
  private async discoverNameservers({
    resolver,
    request,
  }: {
    resolver: DnsResolver;
    request: DnsLookupRequest;
  }): Promise<{
    zone: string;
    servers: { nameserver: string; address: string }[];
  }> {
    const apex = (request.zone ?? request.hostname).replace(/\.$/, "");
    const labels = apex.split(".");
    // An explicit zone is tried as given; otherwise walk up from the host
    // name (www.example.com, example.com, com) to the first name with NS.
    const candidates = request.zone
      ? [apex]
      : labels.map((_, index) => labels.slice(index).join("."));
    let zone: string | undefined;
    let nsNames: string[] = [];
    for (const candidate of candidates) {
      try {
        const found = await resolver.resolveNs(candidate);
        if (found.length > 0) {
          zone = candidate;
          nsNames = found;
          break;
        }
      } catch (error) {
        if (!isNoRecordsAnswer(error)) throw error;
      }
    }
    if (zone === undefined) {
      throw new Error(
        `Could not find the authoritative nameservers for ${request.zone ?? request.hostname}`,
      );
    }

    const servers: { nameserver: string; address: string }[] = [];
    for (const nameserver of nsNames) {
      let addresses: string[] = [];
      try {
        addresses = await resolver.resolve4(nameserver);
      } catch (error) {
        if (!isNoRecordsAnswer(error)) throw error;
      }
      if (addresses.length === 0) {
        try {
          addresses = await resolver.resolve6(nameserver);
        } catch (error) {
          if (!isNoRecordsAnswer(error)) throw error;
        }
      }
      for (const address of addresses) servers.push({ nameserver, address });
    }
    if (servers.length === 0) {
      throw new Error(`The nameservers of ${zone} have no resolvable addresses`);
    }
    return { zone, servers };
  }

  private async resolveRecords({
    resolver,
    hostname,
    recordType,
  }: {
    resolver: DnsResolver;
    hostname: string;
    recordType: DnsRecordType;
  }): Promise<string[]> {
    switch (recordType) {
      case "A": {
        return resolver.resolve4(hostname);
      }
      case "AAAA": {
        return resolver.resolve6(hostname);
      }
      case "CNAME": {
        return resolver.resolveCname(hostname);
      }
      case "MX": {
        const records = await resolver.resolveMx(hostname);
        return records.map((r) => `${r.priority} ${r.exchange}`);
      }
      case "TXT": {
        const records = await resolver.resolveTxt(hostname);
        return records.map((r) => r.join(""));
      }
      case "NS": {
        return resolver.resolveNs(hostname);
      }
      case "SOA": {
        const soa = await resolver.resolveSoa(hostname);
        return [
          `${soa.nsname} ${soa.hostmaster} ${soa.serial} ${soa.refresh} ${soa.retry} ${soa.expire} ${soa.minttl}`,
        ];
      }
      case "SRV": {
        const records = await resolver.resolveSrv(hostname);
        return records.map(
          (r) => `${r.priority} ${r.weight} ${r.port} ${r.name}`,
        );
      }
      case "CAA": {
        const records = await resolver.resolveCaa(hostname);
        return records.flatMap((r) => formatCaa({ record: r }));
      }
      case "PTR": {
        return resolver.resolvePtr(hostname);
      }
    }
  }
}

/** One CAA record as `flags tag "value"` (the dig / zone-file form). */
export function formatCaa({
  record,
}: {
  record: { critical: number; issue?: string; issuewild?: string; iodef?: string };
}): string[] {
  const flags = record.critical === 0 ? 0 : 128;
  const out: string[] = [];
  if (record.issue !== undefined) out.push(`${flags} issue "${record.issue}"`);
  if (record.issuewild !== undefined) {
    out.push(`${flags} issuewild "${record.issuewild}"`);
  }
  if (record.iodef !== undefined) out.push(`${flags} iodef "${record.iodef}"`);
  return out;
}
