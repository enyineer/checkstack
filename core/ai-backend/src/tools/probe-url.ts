import { z } from "zod";
import {
  createGuardedFetch,
  GuardedFetchError,
  type AuthUser,
  type GuardedLookupFn,
} from "@checkstack/backend-api";
import { type Logger } from "@checkstack/common";
import { aiAccess } from "@checkstack/ai-common";
import type { RegisteredAiTool } from "@checkstack/ai-backend-api";
import {
  parseSafeProbeUrl,
  PROBE_DENY_CIDRS,
  PROBE_MAX_BODY_BYTES,
  PROBE_TIMEOUT_MS,
} from "./ssrf-guard";

/** Input for `ai.probeUrl`: the URL to introspect and the HTTP method. */
export const ProbeUrlInputSchema = z.object({
  url: z.string().min(1),
  method: z.enum(["GET", "HEAD"]).default("GET"),
});
export type ProbeUrlInput = z.infer<typeof ProbeUrlInputSchema>;

/** What a probe reports back to the model (no secrets, body capped). */
export const ProbeUrlOutputSchema = z.object({
  url: z.string(),
  status: z.number(),
  statusText: z.string(),
  /** True for a 3xx; `location` carries the redirect target (not followed). */
  redirected: z.boolean(),
  location: z.string().optional(),
  contentType: z.string().optional(),
  /** A safe, small subset of response headers. */
  headers: z.record(z.string(), z.string()),
  /** Up to PROBE_MAX_BODY_BYTES of the body, decoded as text. */
  bodySample: z.string(),
  bodyTruncated: z.boolean(),
});
export type ProbeUrlOutput = z.infer<typeof ProbeUrlOutputSchema>;

/** The probe has no log sink of its own; the guarded fetch only logs at debug. */
const silentLogger: Logger = {
  info() {},
  warn() {},
  error() {},
  debug() {},
};

/** Response headers we surface (never set-cookie / auth-bearing headers). */
const SAFE_HEADERS = ["content-type", "content-length", "server", "location"];

/** Read up to PROBE_MAX_BODY_BYTES of a response body as text (capped). */
async function readCappedText(
  response: Response,
): Promise<{ text: string; truncated: boolean }> {
  if (!response.body) return { text: "", truncated: false };
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  let truncated = false;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    const remaining = PROBE_MAX_BODY_BYTES - total;
    if (value.length >= remaining) {
      chunks.push(value.slice(0, remaining));
      total += remaining;
      truncated = true;
      await reader.cancel();
      break;
    }
    chunks.push(value);
    total += value.length;
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.length;
  }
  return { text: new TextDecoder().decode(merged), truncated };
}

/**
 * `ai.probeUrl` - issue ONE outbound HTTP GET/HEAD so the assistant can see what
 * a URL actually returns (status, content type, a body sample) before drafting a
 * health check's assertions. `effect: "mutate"`: it stores nothing, but the
 * model picks the address and what the URL carries, so the operator sees it
 * first. An unattended run has nobody to look, so it is not offered there.
 *
 * SSRF DEFENSE (the request leaves the CORE BACKEND): the URL shape is validated
 * (`parseSafeProbeUrl` - http(s) only, no loopback/internal host, no private IP
 * literal), then the request goes through the platform's `createGuardedFetch`
 * with the strict {@link PROBE_DENY_CIDRS}: the hostname is DNS-resolved and
 * EVERY resolved IP is checked (catching a public name that resolves to a
 * private IP, including IPv6 spellings of a private IPv4 such as
 * `::ffff:a9fe:a9fe` or NAT64 `64:ff9b::a9fe:a9fe`). Redirects are NOT followed
 * (`maxRedirects: 0`: a 3xx only reports its `location`), the request carries no
 * credentials, times out at PROBE_TIMEOUT_MS, and the body is read capped at
 * PROBE_MAX_BODY_BYTES.
 *
 * `lookupFn` / `fetchImpl` are injectable for tests only; production passes
 * neither (system DNS + global fetch).
 */
export function createProbeUrlTool({
  lookupFn,
  fetchImpl,
}: {
  lookupFn?: GuardedLookupFn;
  fetchImpl?: typeof fetch;
} = {}): RegisteredAiTool<ProbeUrlInput, ProbeUrlOutput> {
  return {
    id: "probeUrl",
    label: "Probe a URL",
    description:
      "Make one outbound HTTP GET or HEAD request to a public URL and return its status code, content type, response headers, and a sample of the body. Use this to inspect what an endpoint returns (e.g. what GET https://foo.bar/status responds with) before drafting a health check's assertions, so you assert on the real response. Redirects are not followed (a 3xx returns its Location). Cannot reach private/internal addresses.",
    effect: "mutate",
    transports: ["chat", "mcp"],
    input: ProbeUrlInputSchema,
    output: ProbeUrlOutputSchema,
    // Same broad chat-read surface as the docs/capability read tools.
    requiredAccessRules: [aiAccess.chatUse.qualifiedId],
    async dryRun({ input }) {
      return {
        summary: `Send one ${input.method} request to ${input.url}.`,
        payload: input,
      };
    },
    async execute({ input }: { input: ProbeUrlInput; principal: AuthUser }) {
      const { url, hostname } = parseSafeProbeUrl(input.url);

      // DNS re-check (inside the guarded fetch): a public-looking hostname must
      // not resolve to a private IP. `maxRedirects: 0` hands a 3xx back as-is.
      const guardedFetch = createGuardedFetch({
        logger: silentLogger,
        denyCidrs: PROBE_DENY_CIDRS,
        maxRedirects: 0,
        ...(lookupFn === undefined ? {} : { lookupFn }),
        ...(fetchImpl === undefined ? {} : { fetchImpl }),
      });

      let response: Response;
      try {
        response = await guardedFetch(url, {
          method: input.method,
          redirect: "manual",
          signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
          // No credentials/cookies; advertise a benign accept.
          headers: { accept: "*/*" },
        });
      } catch (error) {
        if (error instanceof GuardedFetchError) {
          throw new Error(
            `Refusing to probe "${hostname}": it resolves to a private/reserved address (${error.message}).`,
          );
        }
        throw error;
      }

      const headers: Record<string, string> = {};
      for (const name of SAFE_HEADERS) {
        const value = response.headers.get(name);
        if (value !== null) headers[name] = value;
      }

      const redirected = response.status >= 300 && response.status < 400;
      const { text, truncated } =
        input.method === "HEAD"
          ? { text: "", truncated: false }
          : await readCappedText(response);

      return {
        url: url.toString(),
        status: response.status,
        statusText: response.statusText,
        redirected,
        location: response.headers.get("location") ?? undefined,
        contentType: response.headers.get("content-type") ?? undefined,
        headers,
        bodySample: text,
        bodyTruncated: truncated,
      };
    },
  };
}
