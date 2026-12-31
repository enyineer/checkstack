import { tlsServerName, withGuardedAddress } from "@checkstack/net-probe-utils";
import { z } from "zod";
import type { TlsChainEntry } from "@checkstack/healthcheck-common";
import { isIP } from "node:net";
import * as tls from "node:tls";
import { MAX_HOSTNAME_CHARS } from "@checkstack/backend-api";
import { countLabel, Versioned, configString, migrationChain } from "@checkstack/common";
import {
  HealthCheckStrategyBase,
  HealthCheckRunForAggregation,
  VersionedAggregated,
  aggregatedAverage,
  aggregatedMinMax,
  aggregatedCounter,
  mergeAverage,
  mergeCounter,
  mergeMinMax,
  type ConnectedClient,
  type TransportTimings,
  type InferAggregatedResult,
  baseStrategyConfigSchema,
  type StrategyTemplate,
} from "@checkstack/healthcheck-backend-api";
import {
  healthResultBoolean,
  healthResultNumber,
  healthResultString,
  healthResultSchema,
  StrategyCategory,
} from "@checkstack/healthcheck-common";
import {
  tlsTransportPlugin,
  type TlsTransportClient,
  type TlsInspectRequest,
  type TlsCertificateInfo,
} from "./transport-client";

// ============================================================================
// SCHEMAS
// ============================================================================

/**
 * Configuration schema for TLS health checks.
 */
export const tlsConfigSchema = baseStrategyConfigSchema.extend({
  // Templatable: supports `{{ environment.host }}` etc. so one config covers N
  // environments. Presence is enforced POST-RENDER in `createClient` (an empty
  // render must not silently connect to an empty host).
  host: configString({ "x-templatable": true, "x-placeholder": "www.example.com" })
    .max(MAX_HOSTNAME_CHARS)
    .describe("The name of the server whose certificate is checked."),
  port: z.number().int().min(1).max(65_535).default(443).describe("Usually 443."),
  // Templatable and optional: an empty render legitimately means "unset" (SNI
  // falls back to host), so no post-render presence guard is applied.
  servername: configString({ "x-templatable": true })
    .max(MAX_HOSTNAME_CHARS)
    .optional()
    .describe(
      "Server name sent in the TLS handshake (SNI); defaults to the host.",
    )
    .meta({ title: "Server name (SNI)" }),
  minDaysUntilExpiry: z
    .number()
    .int()
    .min(0)
    .max(3650)
    // Below the usual renewal point (30 days before the end), and below the
    // certificate item's own warning at 14 days, so a check warns before it fails.
    .default(7)
    .describe(
      "Fail when the certificate expires in fewer days than this (0 to 3650)",
    )
    .meta({ title: "Minimum days before expiry" }),
  rejectUnauthorized: z
    .boolean()
    .default(true)
    .describe(
      "Fail when the certificate is invalid or self-signed",
    )
    .meta({ title: "Reject untrusted certificates" }),
});

export type TlsConfig = z.infer<typeof tlsConfigSchema>;

/**
 * Post-render validator for the connection `host`. The stored value is a plain
 * templatable string, so presence cannot be checked at store time; the executor
 * renders `{{ environment.* }}` per environment, then this rejects a render that
 * collapsed to empty/whitespace (e.g. an env-less run). An empty host is a
 * config error that prevents the TLS handshake from running - transport-failure
 * semantics - not a "healthy" result.
 */
const renderedRequiredSchema = z.string().trim().min(1);

/**
 * Per-run result metadata.
 */
const tlsResultSchema = healthResultSchema({
  // Connection success is an availability signal. Debounce so a single
  // transient connect failure does not alert on its own.
  connected: healthResultBoolean({
    "x-chart-type": "boolean",
    "x-chart-label": "Connected",
    "x-chart-true-label": "connected",
    "x-chart-false-label": "disconnected",
    "x-chart-priority": 20,
    "x-chart-good-direction": "up",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "dominance",
    "x-anomaly-confirmation-window": 3,
  }),
  // Certificate validity is availability-style: a flip to invalid is a genuine
  // problem. Debounce against transient probe noise.
  isValid: healthResultBoolean({
    "x-chart-type": "boolean",
    "x-chart-label": "Valid",
    "x-chart-true-label": "valid",
    "x-chart-false-label": "invalid",
    "x-chart-priority": 30,
    "x-chart-good-direction": "up",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "dominance",
    "x-anomaly-confirmation-window": 3,
  }),
  // Self-signed is effectively a constant property of the endpoint's
  // configuration: it does not legitimately flip run-to-run, so a learned
  // dominance baseline cannot produce a meaningful default. A real flip
  // (e.g. a swapped cert) already surfaces through isValid. Off by default to
  // avoid baselining a constant; still chartable and opt-in.
  isSelfSigned: healthResultBoolean({
    "x-chart-type": "boolean",
    "x-chart-label": "Self-Signed",
    "x-chart-true-label": "self-signed",
    "x-chart-false-label": "CA-signed",
    "x-chart-priority": 40,
    "x-anomaly-enabled": false,
  }),
  // Days-until-expiry decreases by exactly one per day - deterministic and
  // monotonic, so a learned baseline is the wrong fit. Expiry is a static
  // threshold concern (config: minDaysUntilExpiry), not a statistical outlier.
  // Off by default; remains chartable.
  daysUntilExpiry: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "Days until expiry",
    "x-chart-unit": "days",
    "x-chart-priority": 10,
    "x-chart-good-direction": "up",
    "x-anomaly-enabled": false,
  }),
  error: healthResultString({
    "x-chart-type": "status",
    "x-chart-label": "Error",
    "x-anomaly-enabled": false,
  }).optional(),
});

type TlsResult = z.infer<typeof tlsResultSchema>;

/** Aggregated field definitions for bucket merging */
const tlsAggregatedFields = {
  // Average days-until-expiry inherits the deterministic, monotonic decay of
  // the per-run value, so a learned baseline is meaningless. Off by default;
  // expiry is governed by the static minDaysUntilExpiry threshold.
  avgDaysUntilExpiry: aggregatedAverage({
    "x-chart-type": "line",
    "x-chart-label": "Avg days until expiry",
    "x-chart-unit": "days",
    "x-chart-priority": 10,
    "x-chart-good-direction": "up",
    "x-anomaly-enabled": false,
  }),
  // Minimum days-until-expiry is likewise deterministic and monotonic; a
  // baseline does not apply. Off by default, still chartable.
  minDaysUntilExpiry: aggregatedMinMax({
    "x-chart-type": "line",
    "x-chart-label": "Min days until expiry",
    "x-chart-unit": "days",
    "x-chart-priority": 20,
    "x-chart-good-direction": "up",
    "x-anomaly-enabled": false,
  }),
  // Count of invalid certificates per bucket. A rise is a real validity
  // problem. Debounce so a single bucket blip does not alert.
  invalidCount: aggregatedCounter({
    "x-chart-type": "counter",
    "x-chart-label": "Invalid certificates",
    "x-chart-priority": 30,
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "lower-is-better",
    "x-anomaly-confirmation-window": 3,
  }),
  // Count of connection/inspection errors per bucket. A rise is a real
  // availability problem. Debounce against transient blips.
  errorCount: aggregatedCounter({
    "x-chart-type": "counter",
    "x-chart-label": "Errors",
    "x-chart-priority": 40,
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "lower-is-better",
    "x-anomaly-confirmation-window": 3,
  }),
};

type TlsAggregatedResult = InferAggregatedResult<typeof tlsAggregatedFields>;

// ============================================================================
// TLS CLIENT INTERFACE (for testability)
// ============================================================================

/**
 * Raw `node:tls` peer-certificate shape used by the in-process TLS client
 * implementation. Exported only so the package's own tests can build mock
 * `TlsConnection`s; not part of the plugin's public surface. Use
 * [[TlsCertificateInfo]] from `./transport-client` for the transport contract.
 * @internal
 */
export interface CertificateInfo {
  subject: { CN?: string };
  issuer: { CN?: string; O?: string };
  valid_from: string;
  valid_to: string;
  /** SHA-256 fingerprint (detailed peer certificate only). */
  fingerprint256?: string;
  /** Subject alternative names, e.g. "DNS:example.com, DNS:www.example.com". */
  subjectaltname?: string;
  /** The issuer's certificate; a self-signed root points at itself. */
  issuerCertificate?: CertificateInfo;
}

/** Longest chain walked; real chains are 2-4 certificates. */
const MAX_CHAIN_LENGTH = 10;

/**
 * Flatten a detailed peer certificate into its chain, leaf first. Stops at a
 * self-signed root (whose issuer certificate is itself) or after
 * {@link MAX_CHAIN_LENGTH} entries.
 */
export function buildCertificateChain(leaf: CertificateInfo): TlsChainEntry[] {
  const chain: TlsChainEntry[] = [];
  const seen = new Set<CertificateInfo>();
  let current: CertificateInfo | undefined = leaf;
  while (current && !seen.has(current) && chain.length < MAX_CHAIN_LENGTH) {
    seen.add(current);
    const subject = current.subject?.CN || "Unknown";
    const issuer = current.issuer?.O || current.issuer?.CN || "Unknown";
    const next: CertificateInfo | undefined = current.issuerCertificate;
    const selfSigned =
      next === current ||
      (next === undefined && current.issuer?.CN === current.subject?.CN);
    chain.push({
      subject,
      issuer,
      validFrom: current.valid_from,
      validTo: current.valid_to,
      ...(current.fingerprint256 ? { fingerprint: current.fingerprint256 } : {}),
      ...(current.subjectaltname ? { altNames: current.subjectaltname } : {}),
      selfSigned,
    });
    current = next;
  }
  return chain;
}

/** @internal */
export interface TlsConnection {
  authorized: boolean;
  getPeerCertificate(): CertificateInfo;
  getProtocol(): string | null;
  getCipher(): { name: string } | null;
  /**
   * Does the peer certificate cover `hostname` (SAN first, CN fallback, per
   * RFC 6125)? Optional: a test double may not implement it.
   */
  matchesHostname?(hostname: string): boolean;
  end(): void;
}

/**
 * A connection plus its measured phase timings. `connectMs` is the TCP connect
 * (socket `connect` event) and `tlsMs` is the TLS handshake (between TCP connect
 * and the secure-connect callback). Either may be undefined when the underlying
 * client cannot measure it (e.g. an injected test double).
 */
export interface TimedTlsConnection {
  connection: TlsConnection;
  connectMs?: number;
  tlsMs?: number;
}

export interface TlsClient {
  connect(options: {
    host: string;
    port: number;
    /** SNI name; absent when the target is an IP address (RFC 6066 forbids it). */
    servername?: string;
    rejectUnauthorized: boolean;
    timeout: number;
  }): Promise<TimedTlsConnection>;
}

/**
 * The socket dials an address, so the name to verify is stated: the SNI name,
 * else the configured host.
 */
function tlsIdentityOptions({
  host,
  servername,
}: {
  host: string;
  servername?: string;
}): Pick<tls.ConnectionOptions, "servername" | "checkServerIdentity"> {
  const name = servername ?? tlsServerName(host);
  if (name !== undefined) return { servername: name };
  return {
    checkServerIdentity: (_dialed, certificate) =>
      tls.checkServerIdentity(host, certificate),
  };
}

// Default client using Node.js tls module.
//
// Deliberately NO "Trust Checkstack's certificates" option here: this check's
// job is to judge the server's certificate (validity, expiry, chain) against the
// SYSTEM roots only. Adding the platform's Trusted certificates would make a
// certificate issued by a corporate/private CA look valid to this check. See the
// ALLOWED list in scripts/outbound-tls-trust-guard.test.ts.
const defaultTlsClient: TlsClient = {
  connect(options): Promise<TimedTlsConnection> {
    const dial = (ip: string) =>
      new Promise<TimedTlsConnection>((resolve, reject) => {
      const start = performance.now();
      let tcpConnectedAt: number | undefined;
      const socket = tls.connect(
        {
          host: ip,
          port: options.port,
          ...tlsIdentityOptions(options),
          rejectUnauthorized: options.rejectUnauthorized,
          timeout: options.timeout,
        },
        () => {
          const secureAt = performance.now();
          resolve({
            connection: {
              authorized: socket.authorized,
              getPeerCertificate: () =>
                socket.getPeerCertificate(true) as unknown as CertificateInfo,
              getProtocol: () => socket.getProtocol(),
              getCipher: () => socket.getCipher(),
              matchesHostname: (hostname) =>
                tls.checkServerIdentity(hostname, socket.getPeerCertificate()) ===
                undefined,
              end: () => socket.end(),
            },
            // TCP connect: socket `connect` to first byte of the handshake.
            connectMs:
              tcpConnectedAt === undefined
                ? undefined
                : Math.max(0, tcpConnectedAt - start),
            // TLS handshake: TCP connect to the secure-connect callback. When
            // the `connect` event did not fire (already-connected socket), fall
            // back to measuring the whole connect as handshake.
            tlsMs: Math.max(0, secureAt - (tcpConnectedAt ?? start)),
          });
        },
      );

      socket.on("connect", () => {
        tcpConnectedAt = performance.now();
      });

      socket.on("error", reject);
      socket.setTimeout(options.timeout, () => {
        socket.destroy();
        reject(new Error("Connection timeout"));
      });
    });
    // Resolved and checked once; the socket dials that address.
    return withGuardedAddress({
      host: options.host,
      attempt: ({ ip }) => dial(ip),
    });
  },
};

const days = (count: number) => countLabel({ count, singular: "day" });

/** Why a certificate this close to its end fails the check. */
function describeExpiry({
  daysRemaining,
  minDays,
}: {
  daysRemaining: number;
  minDays: number;
}): string {
  return daysRemaining < 0
    ? "The certificate has expired"
    : `The certificate expires in ${days(daysRemaining)}, but this check needs at least ${days(minDays)}`;
}

// ============================================================================
// STRATEGY
// ============================================================================

export class TlsHealthCheckStrategy extends HealthCheckStrategyBase<
  TlsConfig,
  TlsTransportClient,
  TlsResult,
  typeof tlsAggregatedFields
> {
  id = "tls";
  transport = tlsTransportPlugin;
  label = "TLS certificate";
  description = "Check a TLS (SSL) certificate is valid and not about to expire";
  category = StrategyCategory.NETWORKING;
  connectionIsTheCheck = true;
  example = "when the certificate expires";
  /** Starting points shown as type chips in the health-check editor. */
  templates: ReadonlyArray<StrategyTemplate> = [
    {
      id: "certificate",
      label: "Certificate",
      description: "Check a TLS certificate's validity and days until expiry.",
      icon: "ShieldCheck",
      featuredOrder: 6,
      collectors: [{ collectorId: "healthcheck-tls.certificate" }],
    },
  ];

  private tlsClient: TlsClient;

  constructor(tlsClient: TlsClient = defaultTlsClient) {
    super();
    this.tlsClient = tlsClient;
  }

  config: Versioned<TlsConfig> = new Versioned({
    version: 2, // Bumped for createClient pattern
    schema: tlsConfigSchema,
    migrations: migrationChain<z.input<typeof tlsConfigSchema>>()
      .step({
        fromVersion: 1,
        toVersion: 2,
        description: "Migrate to createClient pattern (no config changes)",
        migrate: (data) => data,
      }),
  });

  result: Versioned<TlsResult> = new Versioned({
    version: 2,
    schema: tlsResultSchema,
    migrations: migrationChain<z.input<typeof tlsResultSchema>>()
      .step({
        fromVersion: 1,
        toVersion: 2,
        description: "Migrate to createClient pattern (no result changes)",
        migrate: (data) => data,
      }),
  });

  aggregatedResult = new VersionedAggregated({
    version: 1,
    fields: tlsAggregatedFields,
  });

  mergeResult(
    { existing, run }: { existing: TlsAggregatedResult | undefined; run: HealthCheckRunForAggregation<TlsResult> },
  ): TlsAggregatedResult {
    const metadata = run.metadata;

    const avgDaysUntilExpiry = mergeAverage(
      { existing: existing?.avgDaysUntilExpiry, value: metadata?.daysUntilExpiry },
    );

    const minDaysUntilExpiry = mergeMinMax(
      { existing: existing?.minDaysUntilExpiry, value: metadata?.daysUntilExpiry },
    );

    const isInvalid = metadata?.isValid === false;
    const invalidCount = mergeCounter({ existing: existing?.invalidCount, increment: isInvalid });

    const hasError = metadata?.error !== undefined;
    const errorCount = mergeCounter({ existing: existing?.errorCount, increment: hasError });

    return { avgDaysUntilExpiry, minDaysUntilExpiry, invalidCount, errorCount };
  }

  protected async connect(
    { config: validatedConfig }: { config: TlsConfig },
  ): Promise<ConnectedClient<TlsTransportClient>> {
    // Post-render guard: `host` is a templatable string, so `.min(1)` cannot run
    // at store time. The executor has already rendered `{{ environment.* }}`
    // into `config.host`; reject a render that collapsed to empty here so the
    // run fails clearly instead of attempting an empty TLS handshake.
    const host = renderedRequiredSchema.safeParse(validatedConfig.host);
    if (!host.success) {
      throw new Error(
        `Rendered host is empty: ${JSON.stringify(validatedConfig.host)}. ` +
          `Check the {{ environment.* }} templating for this environment.`,
      );
    }

    // The name the certificate must cover. As SNI only a DNS name may be sent.
    const expectedName = validatedConfig.servername?.trim() || host.data;
    const { connection, connectMs, tlsMs } = await this.tlsClient.connect({
      host: host.data,
      port: validatedConfig.port,
      ...(isIP(expectedName) === 0 ? { servername: expectedName } : {}),
      rejectUnauthorized: validatedConfig.rejectUnauthorized,
      timeout: validatedConfig.timeout,
    });

    // Surface the measured TCP connect + TLS handshake phases to the executor.
    const timings: TransportTimings = {};
    if (connectMs !== undefined) timings.connectMs = connectMs;
    if (tlsMs !== undefined) timings.tlsMs = tlsMs;

    const cert = connection.getPeerCertificate();
    const validTo = new Date(cert.valid_to);
    const daysUntilExpiry = Math.floor(
      (validTo.getTime() - Date.now()) / (1000 * 60 * 60 * 24),
    );

    const certInfo: TlsCertificateInfo = {
      isValid: connection.authorized,
      isSelfSigned: cert.issuer?.CN === cert.subject?.CN,
      issuer: cert.issuer?.O || cert.issuer?.CN || "Unknown",
      subject: cert.subject?.CN || "Unknown",
      validFrom: cert.valid_from,
      validTo: cert.valid_to,
      daysUntilExpiry,
      daysRemaining: daysUntilExpiry,
      minDaysUntilExpiry: validatedConfig.minDaysUntilExpiry,
      protocol: connection.getProtocol() ?? undefined,
      cipher: connection.getCipher()?.name,
      ...(connection.matchesHostname
        ? {
            hostnameMatch: connection.matchesHostname(expectedName),
          }
        : {}),
      chain: JSON.stringify(buildCertificateChain(cert)),
    };

    const client: TlsTransportClient = {
      async exec(_request: TlsInspectRequest): Promise<TlsCertificateInfo> {
        // Certificate info is captured at connection time
        return certInfo;
      },
    };

    return {
      client,
      timings,
      ...(daysUntilExpiry < validatedConfig.minDaysUntilExpiry
        ? {
            connectionProblem: describeExpiry({
              daysRemaining: daysUntilExpiry,
              minDays: validatedConfig.minDaysUntilExpiry,
            }),
          }
        : {}),
      close: async () => connection.end(),
    };
  }
}
