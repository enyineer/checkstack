import { z } from "zod";

/** Shortest retry hint a delivery may ask for (a vendor's `0` still waits this long). */
export const MIN_RETRY_AFTER_MS = 1000;
/** Longest retry hint honored; a vendor asking for more is capped here. */
export const MAX_RETRY_AFTER_MS = 60 * 60 * 1000;
/** Used when a rate-limited vendor response carries no usable hint. */
export const DEFAULT_RETRY_AFTER_MS = 60_000;

/**
 * Vendor JSON bodies that carry the wait in SECONDS (fractions allowed):
 * Discord `{ retry_after }`, Telegram `{ parameters: { retry_after } }`.
 */
const vendorBodySchema = z.object({
  retry_after: z.number().optional(),
  parameters: z.object({ retry_after: z.number().optional() }).optional(),
});

function readHeader({
  headers,
  name,
}: {
  headers: Headers | Record<string, string | undefined> | undefined;
  name: string;
}): string | undefined {
  if (!headers) return undefined;
  if (headers instanceof Headers) return headers.get(name) ?? undefined;
  const key = Object.keys(headers).find((k) => k.toLowerCase() === name.toLowerCase());
  return key === undefined ? undefined : headers[key];
}

function secondsFromBody({ body }: { body: unknown }): number | undefined {
  let value = body;
  if (typeof value === "string") {
    try {
      value = JSON.parse(value);
    } catch {
      return undefined;
    }
  }
  const parsed = vendorBodySchema.safeParse(value);
  if (!parsed.success) return undefined;
  return parsed.data.retry_after ?? parsed.data.parameters?.retry_after;
}

function msFromHeader({ value, nowMs }: { value: string | undefined; nowMs: number }): number | undefined {
  const text = value?.trim();
  if (!text) return undefined;
  if (/^\d+(\.\d+)?$/.test(text)) return Number(text) * 1000;
  const date = Date.parse(text);
  return Number.isNaN(date) ? undefined : date - nowMs;
}

/**
 * Turns a rate-limited (HTTP 429) vendor response into the wait, in
 * milliseconds, to put in `NotificationDeliveryResult.retryAfterMs`.
 *
 * Reads, in order: the vendor JSON body (Discord `retry_after`, Telegram
 * `parameters.retry_after`; seconds, possibly fractional), then the standard
 * `Retry-After` header (delta-seconds or HTTP-date). With neither, returns
 * `fallbackMs`. The result is always clamped to 1 second .. 1 hour.
 *
 * @example
 * const response = await fetch("https://api.example.com/messages");
 * const retryAfterMs = parseRetryAfter({
 *   headers: response.headers,
 *   body: await response.json(),
 *   nowMs: Date.now(),
 * });
 */
export function parseRetryAfter({
  headers,
  body,
  nowMs,
  fallbackMs = DEFAULT_RETRY_AFTER_MS,
}: {
  headers?: Headers | Record<string, string | undefined>;
  body?: unknown;
  nowMs: number;
  fallbackMs?: number;
}): number {
  const bodySeconds = secondsFromBody({ body });
  const raw =
    bodySeconds !== undefined && Number.isFinite(bodySeconds)
      ? bodySeconds * 1000
      : (msFromHeader({ value: readHeader({ headers, name: "Retry-After" }), nowMs }) ?? fallbackMs);
  return Math.min(MAX_RETRY_AFTER_MS, Math.max(MIN_RETRY_AFTER_MS, Math.ceil(raw)));
}
