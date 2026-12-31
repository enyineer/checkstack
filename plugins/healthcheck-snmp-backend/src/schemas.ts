import { z } from "zod";
import { field, configString, configNumber, secret } from "@checkstack/common";
import {
  MAX_HOSTNAME_CHARS,
  MAX_CREDENTIAL_CHARS,
  MAX_IDENTIFIER_CHARS,
} from "@checkstack/backend-api";
import {
  allowedHostsConfig,
  baseStrategyConfigSchema,
  aggregatedAverage,
  aggregatedCounter,
  mergeAverage,
  mergeCounter,
  VersionedAggregated,
  type HealthCheckRunForAggregation,
  type InferAggregatedResult,
} from "@checkstack/healthcheck-backend-api";
import {
  healthResultNumber,
  healthResultString,
  healthResultSchema,
} from "@checkstack/healthcheck-common";

// ============================================================================
// CONNECTION CONFIG (shared by the strategy)
// ============================================================================

/** Supported SNMP protocol versions. */
export const SNMP_VERSIONS = ["1", "2c", "3"] as const;
export const snmpVersionSchema = z.enum(SNMP_VERSIONS);

/** SNMPv3 security level. */
export const SNMP_SECURITY_LEVELS = ["noAuthNoPriv", "authNoPriv", "authPriv"] as const;
export const snmpSecurityLevelSchema = z.enum(SNMP_SECURITY_LEVELS);

/** SNMPv3 authentication protocol. */
export const SNMP_AUTH_PROTOCOLS = ["md5", "sha", "sha224", "sha256", "sha384", "sha512"] as const;
export const snmpAuthProtocolSchema = z.enum(SNMP_AUTH_PROTOCOLS);

/** SNMPv3 privacy (encryption) protocol. */
export const SNMP_PRIV_PROTOCOLS = ["des", "aes", "aes256b", "aes256r"] as const;
export const snmpPrivProtocolSchema = z.enum(SNMP_PRIV_PROTOCOLS);

/**
 * Connection configuration for the SNMP strategy. Holds the agent target plus
 * v2c community / v3 credentials. Secrets (`community`, `v3AuthKey`,
 * `v3PrivKey`) use `secret()` so they are extracted, redacted on read, and
 * resolved at run time - never stored in plaintext.
 */
export const snmpConfigSchema = baseStrategyConfigSchema.extend({
  // Templatable: supports `{{ environment.host }}` so one check config fans out
  // across N environments/systems. Presence is NOT enforced here with `.min(1)`
  // because `createClient` re-validates the ALREADY-RENDERED config, and an
  // env-less run legitimately renders the template to "" - so emptiness is
  // enforced POST-RENDER in `createClient` (see {@link renderedHostSchema}),
  // matching the other strategy connection fields (TCP/MySQL host).
  host: configString({ "x-templatable": true, "x-destination": true, "x-placeholder": "switch.example.com" })
    .max(MAX_HOSTNAME_CHARS)
    .describe(
      "The name or IP address of the device.",
    ),
  port: configNumber({ "x-destination": true })
    .int()
    .min(1)
    .max(65_535)
    .default(161)
    .describe("Usually 161 (UDP)."),
  version: field
    .enum(SNMP_VERSIONS, {
      label: "Version",
      description: "The version the device is set up for. Only SNMPv3 is encrypted.",
      labels: { "1": "SNMPv1", "2c": "SNMPv2c", "3": "SNMPv3" },
    })
    .default("2c"),
  // Fields that only apply to one SNMP version hide behind the version
  // picker (`x-hidden-when`: hidden when ANY listed sibling value matches).
  community: secret({ id: "community", "x-hidden-when": { version: ["3"] } })
    .max(MAX_CREDENTIAL_CHARS)
    .default("public")
    .describe("SNMP community string (v1 / v2c)"),
  v3Username: configString({ "x-hidden-when": { version: ["1", "2c"] } })
    .max(MAX_IDENTIFIER_CHARS)
    .optional()
    .describe(
      "SNMPv3 user name",
    )
    .meta({ title: "Username" }),
  v3SecurityLevel: field
    .enum(SNMP_SECURITY_LEVELS, {
      label: "Security level",
      description: "Whether the device asks for a password and encrypts its answers.",
      hiddenWhen: { version: ["1", "2c"] },
      labels: {
        noAuthNoPriv: { label: "No authentication, no privacy", description: "User name only" },
        authNoPriv: { label: "Authentication, no privacy", description: "Signed, not encrypted" },
        authPriv: { label: "Authentication and privacy", description: "Signed and encrypted" },
      },
    })
    .default("authPriv"),
  v3AuthProtocol: field
    .enum(SNMP_AUTH_PROTOCOLS, {
      label: "Authentication protocol",
      description: "Must match the setting on the device.",
      hiddenWhen: { version: ["1", "2c"], v3SecurityLevel: ["noAuthNoPriv"] },
      labels: {
        md5: "MD5",
        sha: "SHA-1",
        sha224: "SHA-224",
        sha256: "SHA-256",
        sha384: "SHA-384",
        sha512: "SHA-512",
      },
    })
    .optional(),
  v3AuthKey: secret({
    id: "v3AuthKey",
    "x-hidden-when": { version: ["1", "2c"], v3SecurityLevel: ["noAuthNoPriv"] },
  })
    .max(MAX_CREDENTIAL_CHARS)
    .optional()
    .describe(
      "SNMPv3 authentication key (password)",
    )
    .meta({ title: "Authentication key" }),
  v3PrivProtocol: field
    .enum(SNMP_PRIV_PROTOCOLS, {
      label: "Privacy protocol",
      description: "How answers are encrypted. Must match the setting on the device.",
      hiddenWhen: {
        version: ["1", "2c"],
        v3SecurityLevel: ["noAuthNoPriv", "authNoPriv"],
      },
      labels: {
        des: "DES",
        aes: "AES-128",
        aes256b: "AES-256 (Blumenthal)",
        aes256r: "AES-256 (Reeder)",
      },
    })
    .optional(),
  v3PrivKey: secret({
    id: "v3PrivKey",
    "x-hidden-when": {
      version: ["1", "2c"],
      v3SecurityLevel: ["noAuthNoPriv", "authNoPriv"],
    },
  })
    .max(MAX_CREDENTIAL_CHARS)
    .optional()
    .describe(
      "SNMPv3 privacy (encryption) key (password)",
    )
    .meta({ title: "Privacy key" }),
  ...allowedHostsConfig,
});

export type SnmpConfig = z.infer<typeof snmpConfigSchema>;

/**
 * Post-render validator for the rendered `host`. An empty render (e.g. an
 * env-less run resolving `{{ environment.host }}` to "") is a config error that
 * prevents the probe - transport-failure semantics - not a healthy empty host.
 */
export const renderedHostSchema = z.string().trim().min(1);

// ============================================================================
// RESULT SCHEMA (shared by strategy + collector)
// ============================================================================

export const snmpResultSchema = healthResultSchema({
  // The returned OID value as a number, when representable. Arbitrary OIDs have
  // no inherent "good" direction, so anomaly detection watches for a two-sided
  // deviation from the learned baseline rather than a monotonic trend.
  value: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "OID value",
    "x-chart-priority": 10,
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "deviation",
    "x-anomaly-sensitivity": 2,
    "x-anomaly-confirmation-window": 3,
  }).optional(),
  // Lossless string form of the value (also carries Counter64 values that
  // exceed JS safe-integer range, and non-numeric OctetString / OID / IP
  // values). Assertable text; not a meaningful anomaly baseline.
  valueString: healthResultString({
    "x-chart-type": "text",
    "x-chart-label": "OID value (raw)",
    "x-anomaly-enabled": false,
  }).optional(),
  // The SNMP type name or exception sentinel (noSuchObject / noSuchInstance /
  // endOfMibView). A completed response - assertable, not a failure.
  valueType: healthResultString({
    "x-chart-type": "text",
    "x-chart-label": "SNMP type",
    "x-anomaly-enabled": false,
  }),
  responseTimeMs: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "Response time",
    "x-chart-unit": "ms",
    "x-chart-good-direction": "down",
    "x-chart-priority": 20,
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

export type SnmpResult = z.infer<typeof snmpResultSchema>;

// ============================================================================
// AGGREGATED RESULT (shared by strategy + collector)
// ============================================================================

export const snmpAggregatedFields = {
  avgValue: aggregatedAverage({
    "x-chart-type": "line",
    "x-chart-label": "Avg OID value",
    "x-chart-priority": 10,
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "deviation",
    "x-anomaly-sensitivity": 2,
    "x-anomaly-confirmation-window": 3,
  }),
  avgResponseTime: aggregatedAverage({
    "x-chart-type": "line",
    "x-chart-label": "Avg response time",
    "x-chart-unit": "ms",
    "x-chart-priority": 20,
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "lower-is-better",
    "x-anomaly-sensitivity": 2,
    "x-anomaly-confirmation-window": 3,
    "x-anomaly-min-absolute-delta": 50,
    "x-anomaly-min-relative-delta": 0.5,
  }),
  // Count of runs in the bucket that hit a transport failure. Clear direction,
  // debounced with a confirmation window and a small absolute floor so a single
  // transient failure does not alert.
  errorCount: aggregatedCounter({
    "x-chart-type": "counter",
    "x-chart-label": "Errors",
    "x-chart-priority": 90,
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "lower-is-better",
    "x-anomaly-sensitivity": 1.5,
    "x-anomaly-confirmation-window": 3,
    "x-anomaly-min-absolute-delta": 1,
  }),
};

export type SnmpAggregatedResult = InferAggregatedResult<
  typeof snmpAggregatedFields
>;

/** Shared VersionedAggregated so strategy and collector agree by construction. */
export function createSnmpAggregatedResult() {
  return new VersionedAggregated({ version: 1, fields: snmpAggregatedFields });
}

/**
 * Incrementally merge one run into the aggregated bucket. Shared by the strategy
 * and the collector so the two never drift.
 */
export function mergeSnmpAggregated(
  existing: SnmpAggregatedResult | undefined,
  run: HealthCheckRunForAggregation<SnmpResult>,
): SnmpAggregatedResult {
  const metadata = run.metadata;

  return {
    avgValue: mergeAverage({ existing: existing?.avgValue, value: metadata?.value }),
    avgResponseTime: mergeAverage(
      { existing: existing?.avgResponseTime, value: metadata?.responseTimeMs },
    ),
    errorCount: mergeCounter({ existing: existing?.errorCount, increment: metadata?.error !== undefined }),
  };
}
