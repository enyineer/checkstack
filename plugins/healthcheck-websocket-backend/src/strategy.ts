import { z } from "zod";
import {
  MAX_URL_CHARS,
  MAX_KEY_CHARS,
  MAX_VALUE_CHARS,
  MAX_LIST_ENTRIES,
  resolveEgressProxy,
  MAX_CREDENTIAL_CHARS,
  resolveOutboundCaIf,
} from "@checkstack/backend-api";
import {
  Versioned,
  configString,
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
import { openWebSocket, isIpLiteral } from "./ws-session";
import {
  webSocketTransportPlugin,
  type WebSocketRequest,
  type WebSocketResponse,
  type WebSocketTransportClient,
} from "./transport-client";

// ============================================================================
// SCHEMAS
// ============================================================================

export const webSocketConfigSchema = baseStrategyConfigSchema.extend({
  url: configString({ "x-templatable": true, "x-destination": true, "x-placeholder": "wss://example.com/socket" })
    .max(MAX_URL_CHARS)
    .describe("The address, starting with wss:// (or ws:// without encryption).")
    .meta({ title: "URL" }),
  subprotocols: z
    .array(configString({}).max(MAX_KEY_CHARS).describe("Subprotocol name"))
    .max(MAX_LIST_ENTRIES)
    .default([])
    .describe("Subprotocols to offer in the handshake, e.g. graphql-ws"),
  headers: z
    .array(
      z.object({
        name: z.string().min(1).max(MAX_KEY_CHARS).describe("Header name, e.g. Origin"),
        value: configString({ "x-templatable": true })
          .max(MAX_VALUE_CHARS)
          .describe("What is sent for this name."),
      }),
    )
    .max(MAX_LIST_ENTRIES)
    .default([])
    .describe("Extra handshake headers (at most 100)"),
  bearerToken: secret({ id: "bearerToken" })
    .max(MAX_CREDENTIAL_CHARS)
    .optional()
    .describe("Sent as Authorization: Bearer <token> in the handshake")
    .meta({ title: "Bearer token" }),
  verifyCertificate: configBoolean({})
    .default(true)
    .describe(
      "Fail the check when the server certificate cannot be verified (wss only). Turn off to monitor servers with a self-signed certificate.",
    )
    .meta({ title: "Verify the certificate" }),
  trustCheckstackCertificates: configBoolean({})
    .default(true)
    .describe(
      "Also trust the certificates added under Settings > Outbound network > Trusted certificates (wss only). The system root certificates stay trusted.",
    )
    .meta({ title: "Trust Checkstack's certificates" }),
  ...allowedHostsConfig,
});

export type WebSocketConfig = z.infer<typeof webSocketConfigSchema>;

const renderedUrlSchema = z.string().trim().min(1);

const webSocketResultSchema = healthResultSchema({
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

type WebSocketResult = z.infer<typeof webSocketResultSchema>;

const webSocketAggregatedFields = {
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

type WebSocketAggregatedResult = InferAggregatedResult<typeof webSocketAggregatedFields>;

// ============================================================================
// STRATEGY
// ============================================================================

/**
 * The items of a check run at the same time but share ONE connection, where a
 * reply does not say which message it answers. So the message items take turns,
 * in the order they were asked, and the close waits for all of them.
 */
function createExchangeOrder() {
  let tail: Promise<unknown> = Promise.resolve();
  const exchange = <T>(run: () => Promise<T>): Promise<T> => {
    const turn = tail.then(run);
    // One item's failure is its own; the next one still gets its turn.
    tail = turn.catch(() => {});
    return turn;
  };
  return {
    exchange,
    async last<T>(run: () => Promise<T>): Promise<T> {
      // Items start in the same tick; let those listed after the close ask first.
      await new Promise<void>((resolve) => setImmediate(resolve));
      let seen: Promise<unknown> | undefined;
      while (seen !== tail) {
        seen = tail;
        await seen;
      }
      return exchange(run);
    },
  };
}

const MAX_MESSAGE_BYTES = 64 * 1024;

export class WebSocketHealthCheckStrategy extends HealthCheckStrategyBase<
  WebSocketConfig,
  WebSocketTransportClient,
  WebSocketResult,
  typeof webSocketAggregatedFields
> {
  id = "websocket";
  transport = webSocketTransportPlugin;
  label = "WebSocket";
  description =
    "Open a WebSocket connection, optionally send a message and check the reply";
  category = StrategyCategory.APPLICATION;
  connectionIsTheCheck = true;
  example = "the answer to a message";
  templates: ReadonlyArray<StrategyTemplate> = [
    {
      id: "websocket",
      label: "WebSocket",
      description: "Connect, send a message and check the reply.",
      icon: "Plug",
      collectors: [
        { collectorId: "healthcheck-websocket.connection" },
        { collectorId: "healthcheck-websocket.message" },
      ],
    },
  ];

  config: Versioned<WebSocketConfig> = new Versioned({
    version: 1,
    schema: webSocketConfigSchema,
    migrations: migrationChain<z.input<typeof webSocketConfigSchema>>(),
  });

  result: Versioned<WebSocketResult> = new Versioned({
    version: 1,
    schema: webSocketResultSchema,
    migrations: migrationChain<z.input<typeof webSocketResultSchema>>(),
  });

  aggregatedResult = new VersionedAggregated({
    version: 1,
    fields: webSocketAggregatedFields,
  });

  mergeResult({
    existing,
    run,
  }: {
    existing: WebSocketAggregatedResult | undefined;
    run: HealthCheckRunForAggregation<WebSocketResult>;
  }): WebSocketAggregatedResult {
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
    config: WebSocketConfig;
    signal?: AbortSignal;
  }): Promise<ConnectedClient<WebSocketTransportClient>> {
    const rendered = renderedUrlSchema.safeParse(config.url);
    if (!rendered.success) {
      throw new Error(
        `Rendered URL is empty: ${JSON.stringify(config.url)}. ` +
          `Check the {{ environment.* }} templating for this environment.`,
      );
    }
    let url: URL;
    try {
      url = new URL(rendered.data);
    } catch {
      throw new Error(`Not a valid URL: ${JSON.stringify(rendered.data)}`);
    }
    if (url.protocol !== "ws:" && url.protocol !== "wss:") {
      throw new Error(`The URL must start with ws:// or wss://, got ${url.protocol}//`);
    }
    for (const header of config.headers) {
      if (/[\r\n]/.test(header.name) || /[\r\n]/.test(header.value)) {
        throw new Error(`Header ${JSON.stringify(header.name)} contains a line break`);
      }
    }

    // The proxy settings use the http(s) twin of the URL (HTTP_PROXY applies to
    // ws://, HTTPS_PROXY to wss://).
    const twin = new URL(url.href.replace(/^ws/u, "http"));
    const { proxy } = resolveEgressProxy({ url: twin, proxyUrl: undefined, noProxy: undefined });
    // Direct: guard the TARGET and pin the connection to the validated address.
    // Proxied: the proxy is the only host we connect to, so it is what the
    // denylist guards; the proxy resolves the target (as for the HTTP check).
    const guardedHost = proxy === undefined ? url.hostname : new URL(proxy).hostname;
    const bare = guardedHost.replaceAll(/^\[|\]$/g, "");
    const target = await resolveGuardedTarget({ host: bare });
    const ca =
      url.protocol === "wss:"
        ? await resolveOutboundCaIf({ trust: config.trustCheckstackCertificates })
        : undefined;

    const headers: Record<string, string> = {};
    for (const header of config.headers) headers[header.name] = header.value;
    if (config.bearerToken) headers["Authorization"] = `Bearer ${config.bearerToken}`;

    const started = performance.now();
    const session = await openWebSocket({
      options: {
        url,
        protocols: config.subprotocols,
        headers,
        pinnedIp: proxy === undefined && !isIpLiteral({ host: url.hostname }) ? target.ip : undefined,
        pinnedFamily: proxy === undefined ? target.family : undefined,
        proxy,
        rejectUnauthorized: config.verifyCertificate,
        ca,
        timeoutMs: config.timeout,
        maxMessageBytes: MAX_MESSAGE_BYTES,
      },
    });
    const onAbort = () => session.dispose();
    signal?.addEventListener("abort", onAbort, { once: true });
    const timings: TransportTimings = {
      dnsMs: target.dnsMs,
      connectMs: Math.max(0, Math.round(performance.now() - started)),
    };

    const inOrder = createExchangeOrder();
    const timed = async <T>(run: () => Promise<T>): Promise<T> => {
      const begun = performance.now();
      try {
        return await run();
      } finally {
        timings.processingMs = Math.max(0, Math.round(performance.now() - begun));
      }
    };
    const client: WebSocketTransportClient = {
      async exec(request: WebSocketRequest): Promise<WebSocketResponse> {
        switch (request.action) {
          case "session": {
            return { action: "session", session: session.info };
          }
          case "message": {
            const { send, waitMs } = request;
            return {
              action: "message",
              message: await inOrder.exchange(() => timed(() => session.message({ send, waitMs }))),
            };
          }
          case "close": {
            const { waitMs } = request;
            return {
              action: "close",
              close: await inOrder.last(() => timed(() => session.closeGracefully({ waitMs }))),
            };
          }
        }
      },
    };

    return {
      client,
      timings,
      close: async () => {
        signal?.removeEventListener("abort", onAbort);
        session.dispose();
      },
    };
  }
}
