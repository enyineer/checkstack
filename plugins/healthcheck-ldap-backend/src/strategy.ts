import { z } from "zod";
import {
  MAX_HOSTNAME_CHARS,
  MAX_CREDENTIAL_CHARS,
  MAX_IDENTIFIER_CHARS,
  resolveOutboundCaIf,
} from "@checkstack/backend-api";
import {
  field,
  Versioned,
  configString,
  configNumber,
  configBoolean,
  secret,
  migrationChain,
} from "@checkstack/common";
import {
  HealthCheckStrategyBase,
  type HealthCheckRunForAggregation,
  VersionedAggregated,
  aggregatedAverage,
  aggregatedRate,
  aggregatedCounter,
  mergeAverage,
  mergeRate,
  mergeCounter,
  type ConnectedClient,
  type TransportTimings,
  type InferAggregatedResult,
  allowedHostsConfig,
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
import { resolveGuardedTarget } from "@checkstack/net-probe-utils";
import { openLdapSession } from "./ldap-session";
import {
  ldapTransportPlugin,
  type LdapRequest,
  type LdapResponse,
  type LdapTransportClient,
} from "./transport-client";

// ============================================================================
// SCHEMAS
// ============================================================================

export const ldapConfigSchema = baseStrategyConfigSchema.extend({
  host: configString({ "x-templatable": true, "x-destination": true, "x-placeholder": "ldap.example.com" })
    .max(MAX_HOSTNAME_CHARS)
    .describe("The name or IP address of the server."),
  port: configNumber({ "x-destination": true })
    .int()
    .min(1)
    .max(65_535)
    .default(389)
    .describe("LDAP port: 389 (plain or StartTLS) or 636 (LDAPS)"),
  security: field
    .enum(["none", "starttls", "ldaps"], {
      label: "Connection security",
      description:
        "How the connection is encrypted: not at all, upgraded with StartTLS, or TLS from the first byte",
      labels: {
        none: {
          label: "None",
          description: "Plain text for the whole session",
        },
        starttls: {
          label: "StartTLS",
          description:
            "Connect in plain text, then upgrade with StartTLS (port 389)",
        },
        ldaps: {
          label: "LDAPS",
          description: "Encrypted from the first byte (port 636)",
        },
      },
    })
    .default("starttls"),
  bindDn: configString({ "x-templatable": true })
    .max(MAX_IDENTIFIER_CHARS)
    .optional()
    .describe(
      "Distinguished name to bind as, e.g. cn=monitor,dc=example,dc=com. Leave empty for an anonymous session.",
    )
    .meta({ title: "Bind DN" }),
  bindPassword: secret({ id: "bindPassword" })
    .max(MAX_CREDENTIAL_CHARS)
    .optional()
    .describe("Password for the bind DN")
    .meta({ title: "Bind password" }),
  allowInsecureBind: configBoolean({})
    .default(false)
    .describe(
      "Send the bind DN and password even when the connection is not encrypted. Leave off unless you are testing a plain-text lab server.",
    )
    .meta({ title: "Allow bind without TLS" }),
  verifyCertificate: configBoolean({})
    .default(true)
    .describe(
      "Fail the check when the server certificate cannot be verified. Turn off to monitor servers with a self-signed certificate; the certificate is still reported.",
    )
    .meta({ title: "Verify the certificate" }),
  trustCheckstackCertificates: configBoolean({})
    .default(true)
    .describe(
      "Also trust the certificates added under Settings > Outbound network > Trusted certificates (applies when TLS is used). The system root certificates stay trusted.",
    )
    .meta({ title: "Trust Checkstack's certificates" }),
  ...allowedHostsConfig,
});

export type LdapConfig = z.infer<typeof ldapConfigSchema>;

const renderedRequiredSchema = z.string().trim().min(1);

const ldapResultSchema = healthResultSchema({
  connected: healthResultBoolean({
    "x-chart-type": "boolean",
    "x-chart-label": "Connected",
    "x-chart-true-label": "connected",
    "x-chart-false-label": "disconnected",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "dominance",
    "x-chart-priority": 20,
    "x-chart-good-direction": "up",
  }),
  connectionTimeMs: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "Connection time",
    "x-chart-unit": "ms",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "lower-is-better",
    "x-anomaly-sensitivity": 2,
    "x-anomaly-confirmation-window": 3,
    "x-anomaly-min-absolute-delta": 50,
    "x-anomaly-min-relative-delta": 0.5,
    "x-chart-priority": 10,
  }),
  error: healthResultString({
    "x-chart-type": "status",
    "x-chart-label": "Error",
    "x-anomaly-enabled": false,
  }).optional(),
});

type LdapResult = z.infer<typeof ldapResultSchema>;

const ldapAggregatedFields = {
  avgConnectionTime: aggregatedAverage({
    "x-chart-type": "line",
    "x-chart-label": "Avg connection time",
    "x-chart-unit": "ms",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "lower-is-better",
    "x-anomaly-sensitivity": 2,
    "x-anomaly-confirmation-window": 3,
    "x-anomaly-min-absolute-delta": 50,
    "x-anomaly-min-relative-delta": 0.5,
    "x-chart-priority": 10,
  }),
  successRate: aggregatedRate({
    "x-chart-type": "gauge",
    "x-chart-label": "Success rate",
    "x-chart-unit": "%",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "higher-is-better",
    "x-anomaly-confirmation-window": 3,
    "x-anomaly-min-absolute-delta": 5,
    "x-chart-priority": 20,
  }),
  errorCount: aggregatedCounter({
    "x-chart-type": "counter",
    "x-chart-label": "Errors",
    "x-anomaly-enabled": false,
    "x-chart-priority": 90,
    "x-chart-good-direction": "down",
  }),
};

type LdapAggregatedResult = InferAggregatedResult<typeof ldapAggregatedFields>;

// ============================================================================
// STRATEGY
// ============================================================================

export class LdapHealthCheckStrategy extends HealthCheckStrategyBase<
  LdapConfig,
  LdapTransportClient,
  LdapResult,
  typeof ldapAggregatedFields
> {
  id = "ldap";
  transport = ldapTransportPlugin;
  label = "LDAP";
  description =
    "Connect to a directory server over LDAP: StartTLS or LDAPS, bind and search";
  category = StrategyCategory.INFRASTRUCTURE;
  connectionIsTheCheck = true;
  example = "a search to run";
  templates: ReadonlyArray<StrategyTemplate> = [
    {
      id: "ldap",
      label: "LDAP directory",
      description: "Bind to a directory and run a search.",
      icon: "Network",
      collectors: [
        { collectorId: "healthcheck-ldap.bind" },
        { collectorId: "healthcheck-ldap.search" },
      ],
    },
  ];

  config: Versioned<LdapConfig> = new Versioned({
    version: 1,
    schema: ldapConfigSchema,
    migrations: migrationChain<z.input<typeof ldapConfigSchema>>(),
  });

  result: Versioned<LdapResult> = new Versioned({
    version: 1,
    schema: ldapResultSchema,
    migrations: migrationChain<z.input<typeof ldapResultSchema>>(),
  });

  aggregatedResult = new VersionedAggregated({
    version: 1,
    fields: ldapAggregatedFields,
  });

  mergeResult({
    existing,
    run,
  }: {
    existing: LdapAggregatedResult | undefined;
    run: HealthCheckRunForAggregation<LdapResult>;
  }): LdapAggregatedResult {
    const metadata = run.metadata;
    return {
      avgConnectionTime: mergeAverage({
        existing: existing?.avgConnectionTime,
        value: metadata?.connectionTimeMs,
      }),
      successRate: mergeRate({
        existing: existing?.successRate,
        success: metadata?.connected ?? false,
      }),
      errorCount: mergeCounter({
        existing: existing?.errorCount,
        increment: metadata?.error !== undefined,
      }),
    };
  }

  protected async connect({
    config,
    signal,
  }: {
    config: LdapConfig;
    signal?: AbortSignal;
  }): Promise<ConnectedClient<LdapTransportClient>> {
    const host = renderedRequiredSchema.safeParse(config.host);
    if (!host.success) {
      throw new Error(
        `Rendered host is empty: ${JSON.stringify(config.host)}. ` +
          `Check the {{ environment.* }} templating for this environment.`,
      );
    }
    const target = await resolveGuardedTarget({ host: host.data });
    const ca =
      config.security === "none"
        ? undefined
        : await resolveOutboundCaIf({ trust: config.trustCheckstackCertificates });
    const started = performance.now();
    const session = await openLdapSession({
      options: {
        ip: target.ip,
        host: host.data,
        port: config.port,
        security: config.security,
        bindDn: config.bindDn,
        password: config.bindPassword,
        allowInsecureBind: config.allowInsecureBind,
        rejectUnauthorized: config.verifyCertificate,
        ca,
        timeoutMs: config.timeout,
        signal,
      },
    });
    const onAbort = () => {
      void session.close();
    };
    signal?.addEventListener("abort", onAbort, { once: true });
    const timings: TransportTimings = {
      dnsMs: target.dnsMs,
      connectMs: Math.max(0, Math.round(performance.now() - started)),
    };

    const client: LdapTransportClient = {
      async exec(request: LdapRequest): Promise<LdapResponse> {
        if (request.action === "bind") {
          return { action: "bind", bind: session.bind };
        }
        const searchStarted = performance.now();
        try {
          return {
            action: "search",
            search: await session.search({ request: request.search }),
          };
        } finally {
          timings.processingMs = Math.max(0, Math.round(performance.now() - searchStarted));
        }
      },
    };

    return {
      client,
      timings,
      close: async () => {
        signal?.removeEventListener("abort", onAbort);
        await session.close();
      },
    };
  }
}
