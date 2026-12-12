import {
  getHealthResultMeta,
  type CaptureSection,
  type CollectorCapture,
} from "@checkstack/healthcheck-common";
import { z } from "zod";

/** Stored body cap: the runs viewer shows at most this much of a body. */
export const CAPTURE_BODY_LIMIT_BYTES = 64 * 1024;

/**
 * Header-name fragments whose values are never stored. Matched ANYWHERE in the
 * lower-cased name with `-`, `_`, `.` and spaces removed, so every vendor
 * spelling of a credential header is caught by one rule instead of a list of
 * exact names: `x-goog-api-key`, `apikey`, `x_api_key`, `x-functions-key`,
 * `ocp-apim-subscription-key`, `x-amz-security-token`, `x-hub-signature-256`,
 * `cookie2`, `set-cookie`, `proxy-authorization`, `x-auth-token`, ...
 * Erring on the side of masking is deliberate: a masked harmless header costs
 * nothing, a stored credential is a leak.
 */
const SENSITIVE_HEADER_FRAGMENTS = [
  "auth", // authorization, proxy-authorization, x-auth-token, www-authenticate
  "apikey", // api-key, x-api-key, x-goog-api-key, apikey, x_api_key
  "accesskey",
  "functionskey", // x-functions-key (Azure Functions)
  "subscriptionkey", // ocp-apim-subscription-key
  "token", // x-access-token, x-csrf-token, x-amz-security-token
  "secret", // x-client-secret, x-webhook-secret
  "password",
  "passwd",
  "credential",
  "signature", // x-hub-signature-256, x-slack-signature
  "cookie", // cookie, cookie2, set-cookie
  "session", // x-session-id
  "csrf",
  "xsrf",
  "privatekey",
] as const;

/** Whether a header's value must be masked in a stored capture. */
export function isSensitiveHeaderName(name: string): boolean {
  const normalized = name.toLowerCase().replaceAll(/[-_.\s]/g, "");
  return SENSITIVE_HEADER_FRAGMENTS.some((fragment) =>
    normalized.includes(fragment),
  );
}

export const MASKED_HEADER_VALUE = "••••••";

/** Cut a string to at most `limit` UTF-8 bytes without splitting a code point. */
export function capUtf8({
  text,
  limit,
}: {
  text: string;
  limit: number;
}): { text: string; byteLength: number; truncatedAt?: number } {
  const bytes = new TextEncoder().encode(text);
  if (bytes.length <= limit) return { text, byteLength: bytes.length };
  let end = limit;
  // Back off continuation bytes (10xxxxxx) so the cut lands on a boundary.
  while (end > 0 && ((bytes[end] ?? 0) & 0xC0) === 0x80) end -= 1;
  return {
    text: new TextDecoder().decode(bytes.subarray(0, end)),
    byteLength: bytes.length,
    truncatedAt: end,
  };
}

/** Mask sensitive header values; returns the entries and the masked names. */
export function maskHeaders(
  headers: Record<string, unknown>,
): { entries: Array<[string, string]>; masked: string[] } {
  const entries: Array<[string, string]> = [];
  const masked: string[] = [];
  for (const [name, raw] of Object.entries(headers)) {
    const value = Array.isArray(raw) ? raw.join(", ") : String(raw);
    if (isSensitiveHeaderName(name)) {
      entries.push([name, MASKED_HEADER_VALUE]);
      masked.push(name.toLowerCase());
    } else {
      entries.push([name, value]);
    }
  }
  return { entries, masked };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Capture the raw response fields of a collector result (its EPHEMERAL
 * fields: bodies, headers, output streams) before they are stripped, so the
 * runs viewer can show what the server actually returned. Bodies are capped
 * at {@link CAPTURE_BODY_LIMIT_BYTES} with the real byte count kept; header
 * maps are masked. Returns undefined when the result has nothing to capture.
 */
export function buildCollectorCapture({
  result,
  schema,
}: {
  result: Record<string, unknown>;
  schema: z.ZodType;
}): CollectorCapture | undefined {
  if (!(schema instanceof z.ZodObject)) return undefined;
  const shape = schema.shape as Record<string, z.ZodType>;
  const sections: CaptureSection[] = [];
  for (const [field, fieldSchema] of Object.entries(shape)) {
    const meta = getHealthResultMeta(fieldSchema);
    if (!meta?.["x-ephemeral"] && !meta?.["x-jsonpath"]) continue;
    const value = result[field];
    if (typeof value === "string") {
      const capped = capUtf8({ text: value, limit: CAPTURE_BODY_LIMIT_BYTES });
      sections.push({
        kind: "body",
        field,
        text: capped.text,
        byteLength: capped.byteLength,
        ...(capped.truncatedAt === undefined
          ? {}
          : { truncatedAt: capped.truncatedAt }),
      });
    } else if (isRecord(value)) {
      const { entries, masked } = maskHeaders(value);
      sections.push({ kind: "headers", field, entries, masked });
    }
  }
  return sections.length > 0 ? { sections } : undefined;
}

export type { CaptureSection, CollectorCapture } from "@checkstack/healthcheck-common";