/**
 * Webhook action — generic HTTP POST/PUT/PATCH to an external endpoint.
 *
 * Replaces the legacy `webhookProvider.deliver` path. All template
 * expansion now happens in the dispatch engine before `execute` is
 * called, so this action just builds the request and fires it.
 *
 * SSRF: the request goes through the platform's `createGuardedFetch` with the
 * SAME default egress policy as the HTTP health check
 * (`DEFAULT_EGRESS_DENY_CIDRS`: cloud-metadata, link-local, IPv6 ULA). Internal
 * RFC1918 / loopback receivers stay reachable - posting to an internal service
 * is a legitimate automation. Redirects are still followed (up to 20 hops, like
 * native fetch), but every hop's host is re-validated and credentials are
 * dropped on a cross-origin hop.
 */
import { defineAction, defineArtifactType } from "@checkstack/automation-backend-api";
import { z } from "zod";
import {
  createGuardedFetch,
  readTruncatedText,
  DEFAULT_EGRESS_DENY_CIDRS,
  parseRetryAfter,
  requestTimeoutMs,
  type GuardedLookupFn,
} from "@checkstack/backend-api";
import { dryRunPlan, dryRunProblems, REDACTED, redactHeaders, type DefinedActionOf } from "@checkstack/automation-backend-api";
import {
  extractErrorMessage,
  field,
  configNumber,
  configString,
  withConfigMeta,
  type PlainConfigMeta,
  Versioned,
  secret,
} from "@checkstack/common";
import type { DeliveryHealthTracker, DeliveryOutcome } from "./delivery-health";

type FieldHelp = NonNullable<PlainConfigMeta["x-help"]>;

const SECRET_VALUE_HELP: FieldHelp = {
  summary:
    "The credential the receiver gave you, or a reference to a stored secret.",
  details:
    "Type the value as-is, or reference a secret from Settings > Organization > Secrets with ${{ secrets.NAME }} so you can replace it in one place. A typed value is moved into encrypted storage when you save and is never shown again; a reference is resolved right before the request is sent. Neither appears in run output or dry-run previews. {{ }} templates are not filled in here.",
  example: "${{ secrets.WEBHOOK_TOKEN }}",
};

export const webhookHeaderSchema = z.object({
  name: z.string().min(1).max(256).describe("Header name"),
  value: z.string().max(8192).describe("Header value"),
});

export const webhookSendConfigSchema = z.object({
  url: configString({
    // Where the auth credential is sent: changing it while keeping a stored
    // secret needs re-entering the secret (or the right permission).
    "x-destination": true,
    "x-help": {
      summary: "The full address the request is sent to, including https://.",
      details:
        "Templates may fill in the path or query, but not the host. Internal addresses work; cloud metadata and link-local addresses are always blocked.",
      example: "https://hooks.example.com/checkstack/{{ trigger.payload.systemId }}",
    },
  })
    .url()
    .max(2048)
    .describe("Endpoint URL"),
  method: field
    .enum(["POST", "PUT", "PATCH"], {
      labels: {
        POST: { label: "POST", description: "Send new data. What most receivers expect." },
        PUT: { label: "PUT", description: "Replace what is stored at the URL." },
        PATCH: { label: "PATCH", description: "Change part of what is stored at the URL." },
      },
    })
    .default("POST")
    .describe("HTTP method"),
  contentType: field
    .enum(["application/json", "application/x-www-form-urlencoded"], {
      labels: {
        "application/json": { label: "JSON", description: "application/json" },
        "application/x-www-form-urlencoded": {
          label: "Form encoded",
          description: "application/x-www-form-urlencoded (key=value pairs)",
        },
      },
      help: {
        summary: "Tells the receiver how the body is encoded.",
        details:
          "It must match the body you write: JSON for a JSON body, form encoding for key=value pairs. A mismatch usually gets a 400 or 415 response.",
        example: "application/json",
      },
    })
    .default("application/json")
    .describe("Content-Type of the request body"),
  authType: field
    .enum(["none", "bearer", "basic", "header"], {
      labels: {
        none: "None",
        bearer: { label: "Bearer token", description: "Authorization: Bearer <token>" },
        basic: { label: "Basic auth", description: "A username and password" },
        header: { label: "Custom header", description: "One header such as X-API-Key" },
      },
      help: {
        summary: "How the request proves who it is. The matching fields appear below.",
        details:
          "bearer sends Authorization: Bearer <token>, basic sends a username and password, header sends one custom header such as X-API-Key.",
        example: "bearer",
      },
    })
    .default("none")
    .describe("Authentication method"),
  bearerToken: secret({
    id: "bearerToken",
    "x-hidden-when": { authType: ["", "none", "basic", "header"] },
    "x-help": SECRET_VALUE_HELP,
  })
    .max(8192)
    .optional()
    .describe("Bearer token"),
  basicUsername: configString({
    "x-hidden-when": { authType: ["", "none", "bearer", "header"] },
  })
    .max(1024)
    .optional()
    .describe("Username for HTTP Basic auth (leave empty for none)"),
  basicPassword: secret({
    id: "basicPassword",
    "x-hidden-when": { authType: ["", "none", "bearer", "header"] },
    "x-help": SECRET_VALUE_HELP,
  })
    .max(1024)
    .optional()
    .describe("Password for HTTP Basic auth"),
  authHeaderName: configString({
    "x-hidden-when": { authType: ["", "none", "bearer", "basic"] },
  })
    .max(256)
    .optional()
    .describe(
      "Name of an auth header to send, e.g. Authorization or X-API-Key",
    ),
  authHeaderValue: secret({
    id: "authHeaderValue",
    "x-hidden-when": { authType: ["", "none", "bearer", "basic"] },
    "x-help": SECRET_VALUE_HELP,
  })
    .max(8192)
    .optional()
    .describe("Value of that auth header, e.g. Bearer <token>"),
  customHeaders: withConfigMeta({
    schema: z.array(webhookHeaderSchema).max(100),
    meta: {
      "x-help": {
        summary: "More headers the receiver expects, one per row.",
        details:
          "Values may use {{ }} templates. Put credentials in the authentication fields instead, which are masked in the editor.",
        example: "X-Source: checkstack",
      },
    },
  })
    .optional()
    .describe("Extra HTTP headers to send"),
  body: configString({
    "x-editor-types": ["raw", "json", "yaml", "xml", "formdata"],
    "x-help": {
      summary: "The content of the request. {{ }} templates are filled in before sending.",
      details:
        "In JSON, insert text with the json filter so quotes and line breaks are escaped: {{ value | json }} adds the surrounding quotes for you. Leave the body empty to send none.",
      example: '{ "title": {{ trigger.payload.title | json }}, "severity": "{{ trigger.payload.severity }}" }',
    },
  })
    .max(10_485_760)
    .optional()
    .describe("Request body — already rendered when this action runs"),
  timeout: withConfigMeta({
    schema: requestTimeoutMs(),
    meta: {
      "x-help": {
        summary: "How long to wait for a response, in milliseconds, before the step fails.",
        example: "10000",
      },
    },
  }).describe("Request timeout in milliseconds"),
  retryOnStatus: withConfigMeta(
    {
      schema: z.array(
        configNumber({})
          .int()
          .min(100)
          .max(599)
          .describe("An HTTP status code"),
      ).max(20),
      meta: {
        "x-help": {
          summary: "Response codes that mean try again later instead of fail.",
          details:
            "The request is retried after the receiver's Retry-After time, or 30 seconds without one. Any other non-2xx code fails the step at once.",
          example: "429, 503",
        },
      },
    },
  )
    .optional()
    .describe("Retryable HTTP status codes (e.g., 429, 503)"),
});

export type WebhookSendConfig = z.infer<typeof webhookSendConfigSchema>;

interface WebhookDeliveryArtifact {
  url: string;
  status: number;
  externalId?: string;
  responseBody: string;
}

/** The exact request a webhook step sends. Shared by `execute` and `dryRun`. */
export function buildWebhookRequest({
  config,
}: {
  config: WebhookSendConfig;
}): { headers: Record<string, string>; body: string } {
  const headers: Record<string, string> = {
    "Content-Type": config.contentType,
    "User-Agent": "Checkstack-Automation/1.0",
  };

  switch (config.authType) {
    case "bearer": {
      if (config.bearerToken) {
        headers.Authorization = `Bearer ${config.bearerToken}`;
      }
      break;
    }
    case "basic": {
      if (config.basicUsername && config.basicPassword) {
        const credentials = Buffer.from(
          `${config.basicUsername}:${config.basicPassword}`,
        ).toString("base64");
        headers.Authorization = `Basic ${credentials}`;
      }
      break;
    }
    case "header": {
      if (config.authHeaderName && config.authHeaderValue) {
        headers[config.authHeaderName] = config.authHeaderValue;
      }
      break;
    }
  }

  if (config.customHeaders) {
    for (const header of config.customHeaders) {
      headers[header.name] = header.value;
    }
  }

  return { headers, body: config.body ?? "" };
}

/** Redirect hop budget, matching native `fetch`'s limit of 20. */
/** Most of a receiver's answer that is read. */
const MAX_WEBHOOK_RESPONSE_BYTES = 1024 * 1024;

const MAX_WEBHOOK_REDIRECTS = 20;

export const webhookDeliveryArtifactType = defineArtifactType({
  id: "delivery",
  label: "Webhook delivery",
  description: "Result of an HTTP delivery attempt",
  schema: z.object({
    url: z.string(),
    status: z.number(),
    externalId: z.string().optional(),
    responseBody: z.string(),
  }),
});

/**
 * Build the webhook send action. `lookupFn` / `fetchImpl` are injectable for
 * tests only; production uses {@link webhookSendAction} (system DNS + the
 * guarded fetch's DNS-pinned transport).
 */
export function createWebhookSendAction({
  lookupFn,
  fetchImpl,
  deliveryHealth,
}: {
  lookupFn?: GuardedLookupFn;
  fetchImpl?: typeof fetch;
  /**
   * Records each delivery's outcome per endpoint and opens / clears the
   * "Webhook deliveries failing" problem. Best-effort (never throws).
   */
  deliveryHealth?: DeliveryHealthTracker;
} = {}): DefinedActionOf<WebhookSendConfig, WebhookDeliveryArtifact> {
  return defineAction({
    id: "send",
    label: "Send webhook",
    description: "Sends data to a web address",
    category: "Webhook",
    icon: "Webhook",
    config: new Versioned({
      version: 1,
      schema: webhookSendConfigSchema,
    }),
    produces: webhookDeliveryArtifactType,
    // No network: validates the config and reports the exact request.
    dryRun: async ({ config }) => {
      const problems: string[] = [];
      try {
        const protocol = new URL(config.url).protocol;
        if (protocol !== "http:" && protocol !== "https:") {
          problems.push(`The URL must use http or https, got ${protocol}`);
        }
      } catch {
        problems.push(`The URL "${config.url}" is not valid.`);
      }
      if (config.authType === "bearer" && !config.bearerToken) {
        problems.push("Auth type is bearer but no bearer token is set.");
      }
      if (
        config.authType === "basic" &&
        !(config.basicUsername && config.basicPassword)
      ) {
        problems.push(
          "Auth type is basic but the username or password is missing.",
        );
      }
      if (
        config.authType === "header" &&
        !(config.authHeaderName && config.authHeaderValue)
      ) {
        problems.push(
          "Auth type is header but the header name or value is missing.",
        );
      }
      if (problems.length > 0) return dryRunProblems({ problems });
      const { headers, body } = buildWebhookRequest({ config });
      const shown = redactHeaders({ headers });
      if (config.authType === "header" && config.authHeaderName) {
        shown[config.authHeaderName] = REDACTED;
      }
      return dryRunPlan({
        summary: `Would send ${config.method} ${config.url} (${body.length} byte body, timeout ${config.timeout} ms). Nothing was sent.`,
        payload: {
          method: config.method,
          url: config.url,
          headers: shown,
          body,
        },
      });
    },
    execute: async ({ config, logger, automationId, runId }) => {
      const { headers, body } = buildWebhookRequest({ config });
      const observe = async (outcome: DeliveryOutcome) => {
        await deliveryHealth?.observe({
          url: config.url,
          outcome,
          automationId,
          runId,
          secrets: [config.bearerToken, config.basicPassword, config.authHeaderValue],
        });
      };

      const guardedFetch = createGuardedFetch({
        logger,
        denyCidrs: DEFAULT_EGRESS_DENY_CIDRS,
        maxRedirects: MAX_WEBHOOK_REDIRECTS,
        // Production omits fetchImpl: the pinned transport connects to exactly
        // the validated IP, closing the DNS-rebind window.
        ...(fetchImpl === undefined ? {} : { fetchImpl }),
        ...(lookupFn === undefined ? {} : { lookupFn }),
      });

      try {
        const response = await guardedFetch(config.url, {
          method: config.method,
          headers,
          body,
          signal: AbortSignal.timeout(config.timeout),
        });

        // Another server decides how much it answers; only this much is kept.
        const { text: responseText } = await readTruncatedText({
          response,
          maxBytes: MAX_WEBHOOK_RESPONSE_BYTES,
        });

        if (config.retryOnStatus?.includes(response.status)) {
          await observe({
            ok: false,
            status: response.status,
            error: `Received status ${response.status} (retryable)`,
          });
          return {
            ok: false,
            error: `Received status ${response.status} (retryable)`,
            retryAfterMs: parseRetryAfter({
              headers: response.headers,
              nowMs: Date.now(),
              fallbackMs: 30_000,
            }),
          };
        }

        if (!response.ok) {
          await observe({
            ok: false,
            status: response.status,
            error: `HTTP ${response.status}: ${responseText.slice(0, 200)}`,
          });
          return {
            ok: false,
            error: `HTTP ${response.status}: ${responseText.slice(0, 200)}`,
          };
        }

        let externalId: string | undefined;
        try {
          const json = JSON.parse(responseText) as Record<string, unknown>;
          const candidate = json.id ?? json.externalId ?? json.messageId;
          if (typeof candidate === "string") externalId = candidate;
        } catch {
          // Not JSON — that's fine, no externalId.
        }

        await observe({ ok: true, status: response.status });
        logger.debug(`Webhook delivered to ${config.url}: ${response.status}`);
        return {
          ok: true,
          externalId,
          artifact: {
            url: config.url,
            status: response.status,
            externalId,
            responseBody: responseText.slice(0, 1000),
          },
        };
      } catch (error) {
        const message = extractErrorMessage(error);
        logger.error(`Webhook delivery failed: ${message}`);
        await observe({ ok: false, status: null, error: message });
        // `AbortSignal.timeout` rejects with "The operation timed out.", which
        // contains neither "timeout" nor "timeouts": match both spellings.
        if (
          /time[d ]*out/i.test(message) ||
          message.includes("ECONNREFUSED") ||
          message.includes("ENOTFOUND")
        ) {
          return { ok: false, error: message, retryAfterMs: 30_000 };
        }
        return { ok: false, error: message };
      }
    },
  });
}

export const webhookSendAction = createWebhookSendAction();

