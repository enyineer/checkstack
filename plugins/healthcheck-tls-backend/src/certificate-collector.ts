import { z } from "zod";
import { defineCollectorResult, Versioned } from "@checkstack/common";
import {
  type HealthCheckRunForAggregation,
  type CollectorResult,
  type CollectorStrategy,
  mergeAverage,
  mergeRate,
  VersionedAggregated,
  aggregatedAverage,
  aggregatedRate,
  type InferAggregatedResult,
} from "@checkstack/healthcheck-backend-api";
import {
  healthResultNumber,
  healthResultString,
  healthResultBoolean,
  healthResultSchema, tlsCertificateChainViewer } from "@checkstack/healthcheck-common";
import {
  tlsTransportPlugin,
  type TlsCertificateInfo,
  type TlsTransportClient,
} from "./transport-client";

// ============================================================================
// CONFIGURATION SCHEMA
// ============================================================================

const certificateConfigSchema = z.object({
  // No config needed - just returns cert info from connection
});

export type CertificateConfig = z.infer<typeof certificateConfigSchema>;

// ============================================================================
// RESULT SCHEMAS
// ============================================================================

const certificateResultSchema = healthResultSchema({
  subject: healthResultString({
    "x-chart-type": "text",
    "x-chart-label": "Subject",
    "x-anomaly-enabled": false,
  }),
  issuer: healthResultString({
    "x-chart-type": "text",
    "x-chart-label": "Issuer",
    "x-anomaly-enabled": false,
  }),
  validFrom: healthResultString({
    "x-chart-type": "text",
    "x-chart-label": "Valid from",
    "x-anomaly-enabled": false,
  }),
  validTo: healthResultString({
    "x-chart-type": "text",
    "x-chart-label": "Valid to",
    "x-anomaly-enabled": false,
  }),
  // Certificate days-remaining decreases by exactly one per day - a
  // deterministic, monotonic value. A learned baseline (mu +/- N sigma) is the
  // wrong tool for it: the "anomaly" is simply "below ~30 days", which is a
  // static health threshold (config: minDaysUntilExpiry), not a statistical
  // outlier. Leave it chartable but off by default so it never produces
  // baseline-driven noise; expiry is enforced by the static threshold instead.
  daysRemaining: healthResultNumber({
    "x-chart-type": "gauge",
    "x-chart-label": "Days remaining",
    "x-chart-unit": "days",
    "x-chart-priority": 10,
    "x-chart-good-direction": "up",
    "x-anomaly-enabled": false,
  }),
  // Certificate validity is an availability-style signal: a flip from valid to
  // invalid is a genuine, impactful problem. Debounce so a single transient
  // probe failure does not alert on its own.
  valid: healthResultBoolean({
    "x-chart-type": "boolean",
    "x-chart-label": "Valid",
    "x-chart-true-label": "valid",
    "x-chart-false-label": "invalid",
    "x-chart-priority": 20,
    "x-chart-good-direction": "up",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "dominance",
    "x-anomaly-confirmation-window": 3,
  }),
  // The two facts behind `valid` besides the dates, so a rule can name one.
  trusted: healthResultBoolean({
    "x-chart-type": "boolean",
    "x-chart-label": "Trusted",
    "x-chart-true-label": "trusted",
    "x-chart-false-label": "untrusted",
    "x-chart-priority": 21,
    "x-chart-good-direction": "up",
    "x-anomaly-enabled": false,
  }).optional(),
  selfSigned: healthResultBoolean({
    "x-chart-type": "boolean",
    "x-chart-label": "Self-signed",
    "x-chart-true-label": "self-signed",
    "x-chart-false-label": "signed by another certificate",
    "x-chart-priority": 22,
    "x-anomaly-enabled": false,
  }).optional(),
  // Negotiated protocol and cipher. Metrics, never a failure: the handshake
  // completed, so "TLS 1.0 was negotiated" is for an assertion to judge.
  protocol: healthResultString({
    "x-chart-type": "text",
    "x-chart-label": "Protocol",
    "x-chart-priority": 30,
    "x-anomaly-enabled": false,
  }).optional(),
  // 1.3, 1.2, 1.1 or 1.0, so a minimum is one rule: `protocolVersion >= 1.2`.
  protocolVersion: healthResultNumber({
    "x-chart-type": "gauge",
    "x-chart-label": "Protocol version",
    "x-chart-priority": 31,
    "x-chart-good-direction": "up",
    "x-anomaly-enabled": false,
  }).optional(),
  cipher: healthResultString({
    "x-chart-type": "text",
    "x-chart-label": "Cipher",
    "x-chart-priority": 32,
    "x-anomaly-enabled": false,
  }).optional(),
  // Does the certificate cover the requested name? Only observable for a
  // mismatching certificate when "Reject untrusted certificates" is off,
  // because a strict handshake already fails on a name mismatch.
  hostnameMatch: healthResultBoolean({
    "x-chart-type": "boolean",
    "x-chart-label": "Hostname matches",
    "x-chart-true-label": "matches",
    "x-chart-false-label": "mismatch",
    "x-chart-priority": 33,
    "x-chart-good-direction": "up",
    "x-anomaly-enabled": false,
  }).optional(),
  /** The check's "Minimum days before expiry", for its own rule; never stored or shown. */
  minDaysRemaining: healthResultNumber({
    "x-chart-type": "gauge",
    "x-chart-label": "Minimum days before expiry",
    "x-ephemeral": true,
    "x-uncaptured": true,
    "x-anomaly-enabled": false,
  }).optional(),
  /**
   * The certificate chain (JSON of `TlsChainEntry[]`, leaf first). Ephemeral:
   * captured with the run for the chain viewer, never stored as a metric.
   */
  chain: healthResultString({
    "x-chart-label": "Certificate chain",
    "x-ephemeral": true,
  }).optional(),
});

export type CertificateResult = z.infer<typeof certificateResultSchema>;

// Aggregated result fields definition
const certificateAggregatedFields = {
  // Average days-remaining inherits the same deterministic, monotonic decay as
  // the per-run value, so a learned baseline is meaningless here. Off by
  // default; expiry is governed by the static minDaysUntilExpiry threshold.
  avgDaysRemaining: aggregatedAverage({
    "x-chart-type": "gauge",
    "x-chart-label": "Avg days remaining",
    "x-chart-unit": "days",
    "x-chart-priority": 10,
    "x-chart-good-direction": "up",
    "x-anomaly-enabled": false,
  }),
  // Fraction of probes returning a valid certificate. A drop is a real
  // availability/validity problem. Debounce and require a meaningful drop
  // (a few percent) before alerting so small sampling jitter stays quiet.
  validRate: aggregatedRate({
    "x-chart-type": "gauge",
    "x-chart-label": "Valid rate",
    "x-chart-unit": "%",
    "x-chart-priority": 20,
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "higher-is-better",
    "x-anomaly-confirmation-window": 3,
    "x-anomaly-min-absolute-delta": 5,
  }),
};

// Type inferred from field definitions
export type CertificateAggregatedResult = InferAggregatedResult<
  typeof certificateAggregatedFields
>;

// ============================================================================
// CERTIFICATE COLLECTOR
// ============================================================================

/** What this result means to a user: assertable fields, default rules. */
export const certificateResultContract = defineCollectorResult({
  schema: certificateResultSchema,
  assertable: {
    subject: { label: "Subject", symptom: "has an unexpected certificate subject", kind: "string" },
    issuer: { label: "Issuer", symptom: "has an unexpected certificate issuer", kind: "string" },
    validFrom: { label: "Valid from", symptom: "has an unexpected start date", kind: "string" },
    validTo: { label: "Valid to", symptom: "has an unexpected end date", kind: "string" },
    daysRemaining: { label: "Days remaining", symptom: "has a certificate close to expiring", kind: "number", unit: "days" },
    valid: {
      label: "Valid",
      symptom: "has an invalid certificate",
      kind: "boolean",
      description:
        "Trusted by the system's root certificates, issued for this host name, and within its validity dates.",
    },
    trusted: { label: "Trusted", symptom: "has an untrusted certificate", kind: "boolean" },
    selfSigned: { label: "Self-signed", symptom: "has a self-signed certificate", kind: "boolean" },
    protocol: { label: "Protocol", symptom: "uses an unexpected protocol", kind: "string" },
    protocolVersion: { label: "Protocol version", symptom: "uses an unexpected protocol version", kind: "number" },
    cipher: { label: "Cipher", symptom: "uses an unexpected cipher", kind: "string" },
    hostnameMatch: { label: "Hostname matches", symptom: "has a certificate for a different hostname", kind: "boolean" },
    chain: { label: "Certificate chain", symptom: "has an unexpected certificate chain", kind: "json" },
  },
  viewer: tlsCertificateChainViewer,
  defaults: [
    { field: "valid", operator: "isTrue" },
    { field: "daysRemaining", operator: "greaterThan", value: 14, expectedType: "number", severity: "degraded" },
  ],
});

/**
 * `TLSv1.3` -> 1.3, `TLSv1.2` -> 1.2, `TLSv1` -> 1.0. Undefined for anything
 * else (`SSLv3`, an unknown future label), so the metric is simply absent.
 */
export function parseTlsProtocolVersion({
  protocol,
}: {
  protocol: string;
}): number | undefined {
  const match = /^TLSv(\d)(?:\.(\d))?$/.exec(protocol);
  if (!match) return undefined;
  return Number(`${match[1]}.${match[2] ?? "0"}`);
}

/** Trusted, for this host, and between its two dates. */
function isCertificateValid({
  certificate,
  now,
}: {
  certificate: TlsCertificateInfo;
  now: number;
}): boolean {
  return (
    certificate.isValid &&
    certificate.hostnameMatch !== false &&
    Date.parse(certificate.validFrom) <= now &&
    now <= Date.parse(certificate.validTo)
  );
}

/**
 * Built-in TLS certificate collector.
 * Returns certificate information from the TLS connection.
 */
export class CertificateCollector implements CollectorStrategy<
  TlsTransportClient,
  CertificateConfig,
  CertificateResult,
  typeof certificateAggregatedFields
> {
  id = "certificate";
  label = "TLS certificate";
  instanceNoun = { singular: "certificate", plural: "certificates" };
  description = "Check TLS certificate validity and expiration";

  supportedPlugins = [tlsTransportPlugin];

  allowMultiple = false;

  config = new Versioned({ version: 1, schema: certificateConfigSchema });
  result = new Versioned({ version: 1, schema: certificateResultSchema });
  resultContract = certificateResultContract;
  aggregatedResult = new VersionedAggregated({
    version: 1,
    fields: certificateAggregatedFields,
  });

  async execute({
    client,
  }: {
    config: CertificateConfig;
    client: TlsTransportClient;
    pluginId: string;
  }): Promise<CollectorResult<CertificateResult>> {
    const response = await client.exec({ action: "inspect" });

    if (response.error) {
      return {
        result: {
          subject: "",
          issuer: "",
          validFrom: "",
          validTo: "",
          daysRemaining: 0,
          valid: false,
        },
        error: response.error,
      };
    }

    return {
      result: {
        subject: response.subject ?? "",
        issuer: response.issuer ?? "",
        validFrom: response.validFrom ?? "",
        validTo: response.validTo ?? "",
        daysRemaining: response.daysRemaining ?? 0,
        valid: isCertificateValid({ certificate: response, now: Date.now() }),
        trusted: response.isValid,
        selfSigned: response.isSelfSigned,
        ...(response.protocol
          ? {
              protocol: response.protocol,
              ...(parseTlsProtocolVersion({ protocol: response.protocol }) ===
              undefined
                ? {}
                : {
                    protocolVersion: parseTlsProtocolVersion({
                      protocol: response.protocol,
                    }),
                  }),
            }
          : {}),
        ...(response.cipher ? { cipher: response.cipher } : {}),
        ...(response.hostnameMatch === undefined
          ? {}
          : { hostnameMatch: response.hostnameMatch }),
        ...(response.minDaysUntilExpiry === undefined
          ? {}
          : { minDaysRemaining: response.minDaysUntilExpiry }),
        ...(response.chain ? { chain: response.chain } : {}),
      },
    };
  }

  /** The connection's "Minimum days before expiry" as a rule of this item. */
  compileAssertions({
    result,
  }: {
    config: unknown;
    result: Record<string, unknown>;
  }): ReadonlyArray<unknown> {
    if (typeof result.minDaysRemaining !== "number") return [];
    return [
      {
        id: "tls:min-days",
        field: "daysRemaining",
        operator: "greaterThanOrEqual",
        value: result.minDaysRemaining,
        expectedType: "number",
        severity: "unhealthy",
      },
    ];
  }

  mergeResult(
    { existing, run }: { existing: CertificateAggregatedResult | undefined; run: HealthCheckRunForAggregation<CertificateResult> },
  ): CertificateAggregatedResult {
    const metadata = run.metadata;

    return {
      avgDaysRemaining: mergeAverage(
        { existing: existing?.avgDaysRemaining, value: metadata?.daysRemaining },
      ),
      validRate: mergeRate({ existing: existing?.validRate, success: metadata?.valid }),
    };
  }
}
