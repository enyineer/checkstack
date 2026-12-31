import { z } from "zod";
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
  MAX_HOSTNAME_CHARS,
  MAX_CREDENTIAL_CHARS,
  MAX_IDENTIFIER_CHARS,
  resolveOutboundCaIf,
} from "@checkstack/backend-api";
import {
  HealthCheckStrategyBase,
  type HealthCheckRunForAggregation,
  VersionedAggregated,
  aggregatedRate,
  aggregatedCounter,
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
import { runRoundTrip } from "./roundtrip";
import {
  mailRoundTripTransportPlugin,
  type MailRoundTripClient,
  type MailRoundTripRequest,
  type MailRoundTripOutcome,
} from "./transport-client";

// ============================================================================
// SCHEMAS
// ============================================================================

export const mailRoundTripConfigSchema = baseStrategyConfigSchema.extend({
  // Covers the item's default delivery wait of 60 s plus sending and signing in.
  timeout: baseStrategyConfigSchema.shape.timeout.default(120_000),
  smtpHost: configString({ "x-templatable": true, "x-destination": true, "x-placeholder": "smtp.example.com" })
    .max(MAX_HOSTNAME_CHARS)
    .describe("Sending server hostname.")
    .meta({ title: "Sending host" }),
  smtpPort: configNumber({ "x-destination": true })
    .int()
    .min(1)
    .max(65_535)
    .default(587)
    .describe("Usually 587 with STARTTLS or 465 with TLS.")
    .meta({ title: "Sending port" }),
  smtpSecurity: field
    .enum(["none", "starttls", "tls"], {
      label: "Sending connection security",
      description: "How the Sending connection is encrypted",
      labels: {
        none: { label: "None", description: "Plain text" },
        starttls: { label: "STARTTLS", description: "Upgrade after connecting" },
        tls: { label: "Implicit TLS", description: "Encrypted from the first byte" },
      },
    })
    .default("starttls"),
  smtpUsername: configString({})
    .max(MAX_IDENTIFIER_CHARS)
    .optional()
    .describe("Username for the sending server (leave empty if it needs no sign-in)")
    .meta({ title: "Sending username" }),
  smtpPassword: secret({ id: "smtpPassword" })
    .max(MAX_CREDENTIAL_CHARS)
    .optional()
    .describe("Password for the sending server")
    .meta({ title: "Sending password" }),
  from: configString({ "x-templatable": true })
    .max(MAX_IDENTIFIER_CHARS)
    .describe("Sender address of the probe mail")
    .meta({ title: "Sender address" }),
  to: configString({ "x-templatable": true })
    .max(MAX_IDENTIFIER_CHARS)
    .describe("Recipient address: the mailbox read below must receive it")
    .meta({ title: "Recipient address" }),
  imapHost: configString({ "x-templatable": true, "x-destination": true, "x-placeholder": "imap.example.com" })
    .max(MAX_HOSTNAME_CHARS)
    .describe("Receiving (IMAP) server hostname.")
    .meta({ title: "Receiving (IMAP) host" }),
  imapPort: configNumber({ "x-destination": true })
    .int()
    .min(1)
    .max(65_535)
    .default(993)
    .describe("Usually 993 with TLS.")
    .meta({ title: "Receiving (IMAP) port" }),
  imapSecurity: field
    .enum(["none", "starttls", "tls"], {
      label: "Receiving (IMAP) connection security",
      description: "How the Receiving (IMAP) connection is encrypted",
      labels: {
        none: { label: "None", description: "Plain text" },
        starttls: { label: "STARTTLS", description: "Upgrade after connecting" },
        tls: { label: "Implicit TLS", description: "Encrypted from the first byte" },
      },
    })
    .default("tls"),
  imapUsername: configString({})
    .max(MAX_IDENTIFIER_CHARS)
    .describe("Username for the mailbox")
    .meta({ title: "Mailbox username" }),
  imapPassword: secret({ id: "imapPassword" })
    .max(MAX_CREDENTIAL_CHARS)
    .describe("Password for the mailbox")
    .meta({ title: "Mailbox password" }),
  mailbox: configString({})
    .max(MAX_IDENTIFIER_CHARS)
    .default("INBOX")
    .describe("Mailbox (folder) the probe mail arrives in"),
  allowInsecureAuth: configBoolean({})
    .default(false)
    .describe(
      "Send passwords even over a connection that is not encrypted. Leave off unless you are testing a plain-text lab server.",
    )
    .meta({ title: "Allow authentication without TLS" }),
  verifyCertificate: configBoolean({})
    .default(true)
    .describe("Fail the check when a server certificate cannot be verified")
    .meta({ title: "Verify the certificates" }),
  trustCheckstackCertificates: configBoolean({})
    .default(true)
    .describe(
      "Also trust the certificates added under Settings > Outbound network > Trusted certificates. The system root certificates stay trusted.",
    )
    .meta({ title: "Trust Checkstack's certificates" }),
  ...allowedHostsConfig,
});

export type MailRoundTripConfig = z.infer<typeof mailRoundTripConfigSchema>;

const renderedRequiredSchema = z.string().trim().min(1);

const resultSchema = healthResultSchema({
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
    "x-anomaly-enabled": false,
    "x-chart-priority": 10,
  }),
  error: healthResultString({
    "x-chart-type": "status",
    "x-chart-label": "Error",
    "x-anomaly-enabled": false,
  }).optional(),
});
type MailRoundTripResult = z.infer<typeof resultSchema>;

const aggregatedFields = {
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
type MailRoundTripAggregated = InferAggregatedResult<typeof aggregatedFields>;

// ============================================================================
// STRATEGY
// ============================================================================

export class MailRoundTripHealthCheckStrategy extends HealthCheckStrategyBase<
  MailRoundTripConfig,
  MailRoundTripClient,
  MailRoundTripResult,
  typeof aggregatedFields
> {
  id = "mail-roundtrip";
  transport = mailRoundTripTransportPlugin;
  label = "Mail delivery";
  description =
    "Send a probe mail over SMTP and wait for it to arrive in an IMAP mailbox";
  category = StrategyCategory.EMAIL;
  connectionIsTheCheck = false;
  example = "how long a mail takes to arrive";
  templates: ReadonlyArray<StrategyTemplate> = [
    {
      id: "mail-roundtrip",
      label: "Mail delivery",
      description: "Send a mail and measure how long it takes to arrive.",
      icon: "Mail",
      collectors: [{ collectorId: "healthcheck-mail-roundtrip.delivery" }],
    },
  ];

  config: Versioned<MailRoundTripConfig> = new Versioned({
    version: 1,
    schema: mailRoundTripConfigSchema,
    migrations: migrationChain<z.input<typeof mailRoundTripConfigSchema>>(),
  });

  result: Versioned<MailRoundTripResult> = new Versioned({
    version: 1,
    schema: resultSchema,
    migrations: migrationChain<z.input<typeof resultSchema>>(),
  });

  aggregatedResult = new VersionedAggregated({ version: 1, fields: aggregatedFields });

  mergeResult({
    existing,
    run,
  }: {
    existing: MailRoundTripAggregated | undefined;
    run: HealthCheckRunForAggregation<MailRoundTripResult>;
  }): MailRoundTripAggregated {
    const metadata = run.metadata;
    return {
      successRate: mergeRate({ existing: existing?.successRate, success: metadata?.connected ?? false }),
      errorCount: mergeCounter({ existing: existing?.errorCount, increment: metadata?.error !== undefined }),
    };
  }

  protected async connect({
    config,
    signal,
  }: {
    config: MailRoundTripConfig;
    signal?: AbortSignal;
  }): Promise<ConnectedClient<MailRoundTripClient>> {
    const endsAt = performance.now() + config.timeout;
    const smtpHost = renderedRequiredSchema.safeParse(config.smtpHost);
    const imapHost = renderedRequiredSchema.safeParse(config.imapHost);
    if (!smtpHost.success || !imapHost.success) {
      throw new Error(
        "A rendered host is empty. Check the {{ environment.* }} templating for this environment.",
      );
    }
    // Both servers are checked against the egress denylist; each connection is
    // then pinned to the validated address.
    const smtpTarget = await resolveGuardedTarget({ host: smtpHost.data });
    const imapTarget = await resolveGuardedTarget({ host: imapHost.data });
    const anyTls = config.smtpSecurity !== "none" || config.imapSecurity !== "none";
    const ca = anyTls
      ? await resolveOutboundCaIf({ trust: config.trustCheckstackCertificates })
      : undefined;
    const timings: TransportTimings = { dnsMs: smtpTarget.dnsMs + imapTarget.dnsMs };

    const client: MailRoundTripClient = {
      async exec(request: MailRoundTripRequest): Promise<MailRoundTripOutcome> {
        const started = performance.now();
        try {
          return await runRoundTrip({
            smtp: {
              ip: smtpTarget.ip,
              host: smtpHost.data,
              port: config.smtpPort,
              security: config.smtpSecurity,
              username: config.smtpUsername,
              password: config.smtpPassword,
              from: config.from,
              to: config.to,
            },
            imap: {
              ip: imapTarget.ip,
              host: imapHost.data,
              port: config.imapPort,
              security: config.imapSecurity,
              username: config.imapUsername,
              password: config.imapPassword,
              mailbox: config.mailbox,
            },
            trust: {
              rejectUnauthorized: config.verifyCertificate,
              ca,
              allowInsecureAuth: config.allowInsecureAuth,
              timeoutMs: config.timeout,
            },
            budget: { endsAt, signal },
            request,
          });
        } finally {
          timings.processingMs = Math.max(0, Math.round(performance.now() - started));
        }
      },
    };
    return { client, timings, close: async () => {} };
  }
}
