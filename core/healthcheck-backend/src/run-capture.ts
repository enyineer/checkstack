import { getHealthResultMeta } from "@checkstack/healthcheck-common";
import { z } from "zod";

/** Stored body cap: the runs viewer shows at most this much of a body. */
export const CAPTURE_BODY_LIMIT_BYTES = 64 * 1024;

/** Header names whose values are never stored. */
const SENSITIVE_HEADER = /^(authorization|proxy-authorization|cookie|set-cookie|x-api-key|api-key|x-auth-token|x-access-token|x-csrf-token|x-xsrf-token)$|token|secret|password|session/i;

export const MASKED_HEADER_VALUE = "••••••";

export const CaptureSectionSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("body"),
    field: z.string(),
    text: z.string(),
    /** Real size of the value in bytes (UTF-8), before the cap. */
    byteLength: z.number().int().nonnegative(),
    /** Set when the stored text was cut at this byte count. */
    truncatedAt: z.number().int().nonnegative().optional(),
  }),
  z.object({
    kind: z.literal("headers"),
    field: z.string(),
    entries: z.array(z.tuple([z.string(), z.string()])),
    masked: z.array(z.string()),
  }),
]);
export type CaptureSection = z.infer<typeof CaptureSectionSchema>;

export const CollectorCaptureSchema = z.object({
  sections: z.array(CaptureSectionSchema),
});
export type CollectorCapture = z.infer<typeof CollectorCaptureSchema>;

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
  while (end > 0 && ((bytes[end] ?? 0) & 0xc0) === 0x80) end -= 1;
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
    if (SENSITIVE_HEADER.test(name)) {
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
