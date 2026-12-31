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
import { openImapSession, readMailbox } from "./imap-session";
import {
  imapTransportPlugin,
  type ImapRequest,
  type ImapResponse,
  type ImapTransportClient,
} from "./transport-client";

// ============================================================================
// SCHEMAS
// ============================================================================

export const imapConfigSchema = baseStrategyConfigSchema.extend({
  host: configString({ "x-templatable": true, "x-destination": true, "x-placeholder": "imap.example.com" })
    .max(MAX_HOSTNAME_CHARS)
    .describe("The name or IP address of the server."),
  port: configNumber({ "x-destination": true })
    .int()
    .min(1)
    .max(65_535)
    .default(993)
    .describe("IMAP port: 993 (implicit TLS) or 143 (plain or STARTTLS)"),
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
            "Connect in plain text, then upgrade when the server offers STARTTLS (port 143)",
        },
        tls: {
          label: "Implicit TLS",
          description: "Encrypted from the first byte (port 993)",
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

export type ImapConfig = z.infer<typeof imapConfigSchema>;

const renderedRequiredSchema = z.string().trim().min(1);

const imapResultSchema = healthResultSchema({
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

type ImapResult = z.infer<typeof imapResultSchema>;

const imapAggregatedFields = {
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

type ImapAggregatedResult = InferAggregatedResult<typeof imapAggregatedFields>;

// ============================================================================
// STRATEGY
// ============================================================================

export class ImapHealthCheckStrategy extends HealthCheckStrategyBase<
  ImapConfig,
  ImapTransportClient,
  ImapResult,
  typeof imapAggregatedFields
> {
  id = "imap";
  transport = imapTransportPlugin;
  label = "IMAP";
  description =
    "Connect to a mailbox server over IMAP: TLS, sign-in and mailbox contents";
  category = StrategyCategory.EMAIL;
  connectionIsTheCheck = true;
  example = "the messages in a mailbox";
  templates: ReadonlyArray<StrategyTemplate> = [
    {
      id: "imap",
      label: "IMAP mailbox",
      description: "Sign in and check a mailbox.",
      icon: "Mail",
      collectors: [{ collectorId: "healthcheck-imap.session" }],
    },
  ];

  config: Versioned<ImapConfig> = new Versioned({
    version: 1,
    schema: imapConfigSchema,
    migrations: migrationChain<z.input<typeof imapConfigSchema>>(),
  });

  result: Versioned<ImapResult> = new Versioned({
    version: 1,
    schema: imapResultSchema,
    migrations: migrationChain<z.input<typeof imapResultSchema>>(),
  });

  aggregatedResult = new VersionedAggregated({
    version: 1,
    fields: imapAggregatedFields,
  });

  mergeResult({
    existing,
    run,
  }: {
    existing: ImapAggregatedResult | undefined;
    run: HealthCheckRunForAggregation<ImapResult>;
  }): ImapAggregatedResult {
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
    config: ImapConfig;
    signal?: AbortSignal;
  }): Promise<ConnectedClient<ImapTransportClient>> {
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
    const session = await openImapSession({
      options: {
        ip: target.ip,
        family: target.family,
        host: host.data,
        port: config.port,
        security: config.security,
        username: config.username,
        password: config.password,
        allowInsecureAuth: config.allowInsecureAuth,
        rejectUnauthorized: config.verifyCertificate,
        ca,
        timeoutMs: config.timeout,
      },
    });
    const onAbort = () => session.client.close();
    signal?.addEventListener("abort", onAbort, { once: true });
    const timings: TransportTimings = {
      dnsMs: target.dnsMs,
      connectMs: session.info.connectMs,
    };

    const client: ImapTransportClient = {
      async exec(request: ImapRequest): Promise<ImapResponse> {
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
          return {
            action: "mailbox",
            mailbox: await readMailbox({
              client: session.client,
              path: request.path,
              filter: request.filter,
            }),
          };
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
