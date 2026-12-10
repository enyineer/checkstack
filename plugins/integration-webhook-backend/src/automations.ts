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
import { defineArtifactType } from "@checkstack/automation-backend";
import { z } from "zod";
import {
  configNumber,
  configString,
  createGuardedFetch,
  DEFAULT_EGRESS_DENY_CIDRS,
  requestTimeoutMs,
  Versioned,
  type GuardedLookupFn,
  secret,
} from "@checkstack/backend-api";
import {
  dryRunPlan,
  dryRunProblems,
  REDACTED,
  redactHeaders,
  type ActionDefinition,
} from "@checkstack/automation-backend";
import { extractErrorMessage } from "@checkstack/common";

export const webhookHeaderSchema = z.object({
  name: z.string().min(1).max(256).describe("Header name"),
  value: z.string().max(8192).describe("Header value"),
});

export const webhookSendConfigSchema = z.object({
  url: configString({}).url().max(2048).describe("Endpoint URL"),
  method: z
    .enum(["POST", "PUT", "PATCH"])
    .default("POST")
    .describe("HTTP method"),
  contentType: z
    .enum(["application/json", "application/x-www-form-urlencoded"])
    .default("application/json")
    .describe("Content-Type of the request body"),
  authType: z
    .enum(["none", "bearer", "basic", "header"])
    .default("none")
    .describe("Authentication method"),
  bearerToken: secret({
    "x-hidden-when": { authType: ["", "none", "basic", "header"] },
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
    "x-hidden-when": { authType: ["", "none", "bearer", "header"] },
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
    "x-hidden-when": { authType: ["", "none", "bearer", "basic"] },
  })
    .max(8192)
    .optional()
    .describe("Value of that auth header, e.g. Bearer <token>"),
  customHeaders: z
    .array(webhookHeaderSchema)
    .max(100)
    .optional()
    .describe("Extra HTTP headers to send"),
  body: configString({
    "x-editor-types": ["raw", "json", "yaml", "xml", "formdata"],
  })
    .max(10_485_760)
    .optional()
    .describe("Request body — already rendered when this action runs"),
  timeout: requestTimeoutMs().describe("Request timeout in milliseconds"),
  retryOnStatus: z
    .array(
      configNumber({})
        .int()
        .min(100)
        .max(599)
        .describe("An HTTP status code"),
    )
    .max(20)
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
}: {
  lookupFn?: GuardedLookupFn;
  fetchImpl?: typeof fetch;
} = {}): ActionDefinition<WebhookSendConfig, WebhookDeliveryArtifact> {
  return {
    id: "send",
    label: "Send webhook",
    description: "Deliver a payload to an HTTP endpoint",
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
    execute: async ({ config, logger }) => {
      const { headers, body } = buildWebhookRequest({ config });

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

        const responseText = await response.text();

        if (config.retryOnStatus?.includes(response.status)) {
          const retryAfter = response.headers.get("Retry-After");
          const retryAfterMs = retryAfter
            ? Number.parseInt(retryAfter, 10) * 1000
            : 30_000;
          return {
            success: false,
            error: `Received status ${response.status} (retryable)`,
            retryAfterMs,
          };
        }

        if (!response.ok) {
          return {
            success: false,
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

        logger.debug(`Webhook delivered to ${config.url}: ${response.status}`);
        return {
          success: true,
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
        if (
          message.includes("timeout") ||
          message.includes("ECONNREFUSED") ||
          message.includes("ENOTFOUND")
        ) {
          return { success: false, error: message, retryAfterMs: 30_000 };
        }
        return { success: false, error: message };
      }
    },
  };
}

export const webhookSendAction: ActionDefinition<
  WebhookSendConfig,
  WebhookDeliveryArtifact
> = createWebhookSendAction();

