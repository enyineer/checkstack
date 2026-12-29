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
import {
  connectGuardedTcp,
  connectGuardedTls,
  createSerialQueue,
  describeTlsPeer,
  upgradeToTls,
  type TlsTrust,
} from "@checkstack/net-probe-utils";
import type { Socket } from "node:net";
import type { TLSSocket } from "node:tls";
import {
  SmtpConnection,
  parseEhloCapabilities,
  type SmtpReply,
} from "./smtp-protocol";
import {
  smtpTransportPlugin,
  type SmtpAuthOutcome,
  type SmtpEnvelopeOutcome,
  type SmtpRequest,
  type SmtpResponse,
  type SmtpSessionInfo,
  type SmtpTransportClient,
} from "./transport-client";

// ============================================================================
// SCHEMAS
// ============================================================================

export const smtpConfigSchema = baseStrategyConfigSchema.extend({
  host: configString({ "x-templatable": true, "x-destination": true, "x-placeholder": "mail.example.com" })
    .max(MAX_HOSTNAME_CHARS)
    .describe("The name or IP address of the server."),
  port: configNumber({ "x-destination": true })
    .int()
    .min(1)
    .max(65_535)
    .default(25)
    .describe("SMTP port: 25 (server to server), 587 (submission) or 465 (implicit TLS)"),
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
            "Connect in plain text, then upgrade when the server offers STARTTLS (ports 25 and 587)",
        },
        tls: {
          label: "Implicit TLS",
          description: "Encrypted from the first byte (port 465)",
        },
      },
    })
    .default("starttls"),
  ehloName: configString({})
    .max(MAX_HOSTNAME_CHARS)
    .default("checkstack.local")
    .describe("Name announced to the server in EHLO")
    .meta({ title: "EHLO name" }),
  username: configString({})
    .max(MAX_IDENTIFIER_CHARS)
    .optional()
    .describe("Needed only for the check item that signs in"),
  password: secret({ id: "password" })
    .max(MAX_CREDENTIAL_CHARS)
    .optional()
    .describe("The password of this user"),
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

export type SmtpConfig = z.infer<typeof smtpConfigSchema>;

const renderedRequiredSchema = z.string().trim().min(1);

const smtpResultSchema = healthResultSchema({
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

type SmtpResult = z.infer<typeof smtpResultSchema>;

const smtpAggregatedFields = {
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

type SmtpAggregatedResult = InferAggregatedResult<typeof smtpAggregatedFields>;

// ============================================================================
// PROTOCOL STEPS
// ============================================================================

function elapsedMs({ since }: { since: number }): number {
  return Math.max(0, Math.round(performance.now() - since));
}

function isOk({ reply }: { reply: SmtpReply }): boolean {
  return reply.code >= 200 && reply.code < 300;
}

/** EHLO, falling back to HELO when the server does not know EHLO. */
async function greet({
  connection,
  name,
}: {
  connection: SmtpConnection;
  name: string;
}): Promise<SmtpReply> {
  const ehlo = await connection.command({ line: `EHLO ${name}` });
  if (ehlo.code >= 500 && ehlo.code < 600) {
    return connection.command({ line: `HELO ${name}` });
  }
  return ehlo;
}

function base64(value: string): string {
  return Buffer.from(value, "utf8").toString("base64");
}

/** Strip anything that could end the command line or the path. */
function addressOf({ value }: { value: string }): string {
  return value.replaceAll(/[\r\n<>]/g, "");
}

async function authenticate({
  connection,
  session,
  config,
}: {
  connection: SmtpConnection;
  session: SmtpSessionInfo;
  config: SmtpConfig;
}): Promise<SmtpAuthOutcome> {
  const skipped = (reason: string): SmtpAuthOutcome => ({
    attempted: false,
    skippedReason: reason,
    mechanism: undefined,
    code: undefined,
    message: undefined,
    authenticated: false,
    authMs: undefined,
  });
  if (!config.username || !config.password) {
    return skipped("No username and password are configured");
  }
  if (!session.secure && !config.allowInsecureAuth) {
    return skipped(
      "The connection is not encrypted, so the credentials were not sent",
    );
  }
  const mechanisms = session.authMechanisms;
  const mechanism = mechanisms.includes("PLAIN")
    ? "PLAIN"
    : mechanisms.includes("LOGIN")
      ? "LOGIN"
      : undefined;
  if (mechanism === undefined) {
    return skipped(
      mechanisms.length === 0
        ? "The server does not offer AUTH"
        : `The server offers no supported mechanism (${mechanisms.join(", ")}); PLAIN and LOGIN are supported`,
    );
  }
  const started = performance.now();
  let reply: SmtpReply;
  if (mechanism === "PLAIN") {
    reply = await connection.command({
      line: `AUTH PLAIN ${base64(`\u0000${config.username}\u0000${config.password}`)}`,
    });
  } else {
    reply = await connection.command({ line: "AUTH LOGIN" });
    if (reply.code === 334) {
      reply = await connection.command({ line: base64(config.username) });
    }
    if (reply.code === 334) {
      reply = await connection.command({ line: base64(config.password) });
    }
  }
  return {
    attempted: true,
    skippedReason: undefined,
    mechanism,
    code: reply.code,
    message: reply.text,
    authenticated: reply.code === 235,
    authMs: elapsedMs({ since: started }),
  };
}

async function checkEnvelope({
  connection,
  from,
  to,
}: {
  connection: SmtpConnection;
  from: string;
  to: string;
}): Promise<SmtpEnvelopeOutcome> {
  const mailFrom = await connection.command({
    line: `MAIL FROM:<${addressOf({ value: from })}>`,
  });
  if (!isOk({ reply: mailFrom })) {
    return {
      mailFromCode: mailFrom.code,
      rcptCode: undefined,
      rcptMessage: undefined,
    };
  }
  const rcpt = await connection.command({
    line: `RCPT TO:<${addressOf({ value: to })}>`,
  });
  // Abort the transaction: this check never sends a message.
  await connection.command({ line: "RSET" });
  return {
    mailFromCode: mailFrom.code,
    rcptCode: rcpt.code,
    rcptMessage: rcpt.text,
  };
}

// ============================================================================
// STRATEGY
// ============================================================================

export class SmtpHealthCheckStrategy extends HealthCheckStrategyBase<
  SmtpConfig,
  SmtpTransportClient,
  SmtpResult,
  typeof smtpAggregatedFields
> {
  id = "smtp";
  transport = smtpTransportPlugin;
  label = "SMTP";
  description =
    "Connect to a mail server over SMTP: banner, STARTTLS or implicit TLS, capabilities and sign-in";
  category = StrategyCategory.EMAIL;
  connectionIsTheCheck = true;
  example = "whether the server accepts mail for a recipient";
  templates: ReadonlyArray<StrategyTemplate> = [
    {
      id: "smtp",
      label: "SMTP server",
      description: "Check the banner, TLS and features of a mail server.",
      icon: "Mail",
      collectors: [{ collectorId: "healthcheck-smtp.session" }],
    },
  ];

  config: Versioned<SmtpConfig> = new Versioned({
    version: 1,
    schema: smtpConfigSchema,
    migrations: migrationChain<z.input<typeof smtpConfigSchema>>(),
  });

  result: Versioned<SmtpResult> = new Versioned({
    version: 1,
    schema: smtpResultSchema,
    migrations: migrationChain<z.input<typeof smtpResultSchema>>(),
  });

  aggregatedResult = new VersionedAggregated({
    version: 1,
    fields: smtpAggregatedFields,
  });

  mergeResult({
    existing,
    run,
  }: {
    existing: SmtpAggregatedResult | undefined;
    run: HealthCheckRunForAggregation<SmtpResult>;
  }): SmtpAggregatedResult {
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
    config: SmtpConfig;
    signal?: AbortSignal;
  }): Promise<ConnectedClient<SmtpTransportClient>> {
    const host = renderedRequiredSchema.safeParse(config.host);
    if (!host.success) {
      throw new Error(
        `Rendered host is empty: ${JSON.stringify(config.host)}. ` +
          `Check the {{ environment.* }} templating for this environment.`,
      );
    }
    const timeoutMs = config.timeout;
    const ca =
      config.security === "none"
        ? undefined
        : await resolveOutboundCaIf({ trust: config.trustCheckstackCertificates });
    const trust: TlsTrust = {
      rejectUnauthorized: config.verifyCertificate,
      ...(ca === undefined ? {} : { ca }),
    };

    const timings: TransportTimings = {};
    let socket: Socket;
    let tlsSocket: TLSSocket | undefined;
    if (config.security === "tls") {
      const connected = await connectGuardedTls({
        host: host.data,
        port: config.port,
        timeoutMs,
        trust,
      });
      socket = connected.socket;
      tlsSocket = connected.socket;
      timings.dnsMs = connected.dnsMs;
      timings.connectMs = connected.connectMs;
      timings.tlsMs = connected.tlsMs;
    } else {
      const connected = await connectGuardedTcp({
        host: host.data,
        port: config.port,
        timeoutMs,
      });
      socket = connected.socket;
      timings.dnsMs = connected.dnsMs;
      timings.connectMs = connected.connectMs;
    }

    const connection = new SmtpConnection(socket, timeoutMs);
    const onAbort = () => connection.close();
    signal?.addEventListener("abort", onAbort, { once: true });

    let session: SmtpSessionInfo;
    try {
      session = await this.establishSession({
        connection,
        config,
        host: host.data,
        trust,
        socket,
        tlsSocket,
        timings,
      });
    } catch (error) {
      connection.close();
      signal?.removeEventListener("abort", onAbort);
      throw error;
    }

    const runRequest = async (request: SmtpRequest): Promise<SmtpResponse> => {
      const started = performance.now();
      try {
        switch (request.action) {
          case "session": {
            return { action: "session", session };
          }
          case "auth": {
            return {
              action: "auth",
              auth: await authenticate({ connection, session, config }),
            };
          }
          case "envelope": {
            if (session.ehloCode === undefined) {
              throw new Error(
                "The server did not accept the greeting, so no envelope check could run",
              );
            }
            return {
              action: "envelope",
              envelope: await checkEnvelope({
                connection,
                from: request.from,
                to: request.to,
              }),
            };
          }
        }
      } finally {
        timings.processingMs = elapsedMs({ since: started });
      }
    };
    // Collectors run at the same time but share this one session, and an SMTP
    // dialog is several commands that must not mix with another one.
    const inTurn = createSerialQueue();
    const client: SmtpTransportClient = {
      exec: (request: SmtpRequest) => inTurn(() => runRequest(request)),
    };

    return {
      client,
      timings,
      close: async () => {
        signal?.removeEventListener("abort", onAbort);
        await connection.quit();
      },
    };
  }

  /** Banner, EHLO and (when configured) STARTTLS, up to a ready session. */
  private async establishSession({
    connection,
    config,
    host,
    trust,
    socket,
    tlsSocket,
    timings,
  }: {
    connection: SmtpConnection;
    config: SmtpConfig;
    host: string;
    trust: TlsTrust;
    socket: Socket;
    tlsSocket: TLSSocket | undefined;
    timings: TransportTimings;
  }): Promise<SmtpSessionInfo> {
    const greetingStarted = performance.now();
    const banner = await connection.readReply();
    const greetingMs = elapsedMs({ since: greetingStarted });
    timings.waitMs = greetingMs;

    const session: SmtpSessionInfo = {
      bannerCode: banner.code,
      banner: banner.text,
      ehloCode: undefined,
      capabilities: [],
      supportsStarttls: false,
      authMechanisms: [],
      maxMessageSizeBytes: undefined,
      starttlsAttempted: false,
      starttlsCode: undefined,
      secure: tlsSocket !== undefined,
      tls: tlsSocket ? describeTlsPeer({ socket: tlsSocket }) : undefined,
      greetingMs,
      ehloMs: undefined,
    };
    // A server that refuses us at the door (421, 554) has completed the
    // conversation: the code is the result. There is nothing to negotiate.
    if (banner.code !== 220) return session;

    const ehloStarted = performance.now();
    const ehlo = await greet({ connection, name: config.ehloName });
    session.ehloMs = elapsedMs({ since: ehloStarted });
    session.ehloCode = ehlo.code;
    if (!isOk({ reply: ehlo })) return session;
    let capabilities = parseEhloCapabilities({ lines: ehlo.lines });
    session.supportsStarttls = capabilities.supportsStarttls;

    if (config.security === "starttls" && capabilities.supportsStarttls) {
      session.starttlsAttempted = true;
      const reply = await connection.command({ line: "STARTTLS" });
      session.starttlsCode = reply.code;
      if (reply.code === 220) {
        connection.detachForTlsUpgrade();
        const upgraded = await upgradeToTls({
          socket,
          host,
          trust,
          timeoutMs: config.timeout,
        });
        connection.attach({ socket: upgraded.socket });
        timings.tlsMs = upgraded.tlsMs;
        session.secure = true;
        session.tls = describeTlsPeer({ socket: upgraded.socket });
        // Extensions announced before the upgrade must not be trusted.
        const again = await greet({ connection, name: config.ehloName });
        session.ehloCode = again.code;
        if (!isOk({ reply: again })) return session;
        capabilities = parseEhloCapabilities({ lines: again.lines });
      }
    }
    session.capabilities = capabilities.keywords;
    session.authMechanisms = capabilities.authMechanisms;
    session.maxMessageSizeBytes = capabilities.maxMessageSizeBytes;
    return session;
  }
}
