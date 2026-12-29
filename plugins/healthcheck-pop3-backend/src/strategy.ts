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
import { openPop3Session } from "./pop3-session";
import {
  pop3TransportPlugin,
  type Pop3Request,
  type Pop3Response,
  type Pop3TransportClient,
} from "./transport-client";

// ============================================================================
// SCHEMAS
// ============================================================================

export const pop3ConfigSchema = baseStrategyConfigSchema.extend({
  host: configString({ "x-templatable": true, "x-destination": true, "x-placeholder": "pop3.example.com" })
    .max(MAX_HOSTNAME_CHARS)
    .describe("The name or IP address of the server."),
  port: configNumber({ "x-destination": true })
    .int()
    .min(1)
    .max(65_535)
    .default(995)
    .describe("POP3 port: 995 (implicit TLS) or 110 (plain or STLS)"),
  security: field
    .enum(["none", "starttls", "tls"], {
      label: "Connection security",
      description:
        "How the connection is encrypted: not at all, upgraded with STARTTLS, or TLS from the first byte",
      labels: {
        none: {
          label: "None",
          description: "Plain text for the whole session",
        },
        starttls: {
          label: "STARTTLS",
          description:
            "Connect in plain text, then upgrade when the server offers STARTTLS (port 110)",
        },
        tls: {
          label: "Implicit TLS",
          description: "Encrypted from the first byte (port 995)",
        },
      },
    })
    .default("tls"),
  username: configString({})
    .max(MAX_IDENTIFIER_CHARS)
    .optional()
    .describe("Username for signing in (leave empty to only check the connection)"),
  password: secret({ id: "password" })
    .max(MAX_CREDENTIAL_CHARS)
    .optional()
    .describe("Password for signing in"),
  allowInsecureAuth: configBoolean({})
    .default(false)
    .describe(
      "Send the username and password even when the connection is not encrypted. Leave off unless you are testing a plain-text lab server.",
    )
    .meta({ title: "Allow authentication without TLS" }),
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

export type Pop3Config = z.infer<typeof pop3ConfigSchema>;

const renderedRequiredSchema = z.string().trim().min(1);

const pop3ResultSchema = healthResultSchema({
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

type Pop3Result = z.infer<typeof pop3ResultSchema>;

const pop3AggregatedFields = {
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

type Pop3AggregatedResult = InferAggregatedResult<typeof pop3AggregatedFields>;

// ============================================================================
// STRATEGY
// ============================================================================

export class Pop3HealthCheckStrategy extends HealthCheckStrategyBase<
  Pop3Config,
  Pop3TransportClient,
  Pop3Result,
  typeof pop3AggregatedFields
> {
  id = "pop3";
  transport = pop3TransportPlugin;
  label = "POP3";
  description =
    "Connect to a mailbox server over POP3: TLS, sign-in and the message count";
  category = StrategyCategory.EMAIL;
  connectionIsTheCheck = true;
  example = "the messages in a mailbox";
  templates: ReadonlyArray<StrategyTemplate> = [
    {
      id: "pop3",
      label: "POP3 mailbox",
      description: "Sign in and check a mailbox.",
      icon: "Mail",
      collectors: [{ collectorId: "healthcheck-pop3.session" }],
    },
  ];

  config: Versioned<Pop3Config> = new Versioned({
    version: 1,
    schema: pop3ConfigSchema,
    migrations: migrationChain<z.input<typeof pop3ConfigSchema>>(),
  });

  result: Versioned<Pop3Result> = new Versioned({
    version: 1,
    schema: pop3ResultSchema,
    migrations: migrationChain<z.input<typeof pop3ResultSchema>>(),
  });

  aggregatedResult = new VersionedAggregated({
    version: 1,
    fields: pop3AggregatedFields,
  });

  mergeResult({
    existing,
    run,
  }: {
    existing: Pop3AggregatedResult | undefined;
    run: HealthCheckRunForAggregation<Pop3Result>;
  }): Pop3AggregatedResult {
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
    config: Pop3Config;
    signal?: AbortSignal;
  }): Promise<ConnectedClient<Pop3TransportClient>> {
    const host = renderedRequiredSchema.safeParse(config.host);
    if (!host.success) {
      throw new Error(
        `Rendered host is empty: ${JSON.stringify(config.host)}. ` +
          `Check the {{ environment.* }} templating for this environment.`,
      );
    }
    const ca =
      config.security === "none"
        ? undefined
        : await resolveOutboundCaIf({ trust: config.trustCheckstackCertificates });
    const session = await openPop3Session({
      options: {
        host: host.data,
        port: config.port,
        security: config.security,
        username: config.username,
        password: config.password,
        allowInsecureAuth: config.allowInsecureAuth,
        trust: {
          rejectUnauthorized: config.verifyCertificate,
          ...(ca === undefined ? {} : { ca }),
        },
        timeoutMs: config.timeout,
      },
    });
    const onAbort = () => {
      void session.close();
    };
    signal?.addEventListener("abort", onAbort, { once: true });
    const timings: TransportTimings = {
      dnsMs: session.dns.dnsMs,
      connectMs: session.dns.connectMs,
      ...(session.dns.tlsMs === undefined ? {} : { tlsMs: session.dns.tlsMs }),
    };

    const client: Pop3TransportClient = {
      async exec(request: Pop3Request): Promise<Pop3Response> {
        const started = performance.now();
        try {
          if (request.action === "session") {
            return { action: "session", session: session.info };
          }
          if (!session.info.authenticated) {
            throw new Error(
              "Not signed in, so the mailbox cannot be read. Configure a username and password.",
            );
          }
          return { action: "mailbox", mailbox: await session.stat() };
        } finally {
          timings.processingMs = Math.max(0, Math.round(performance.now() - started));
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
