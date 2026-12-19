import {
  getHealthResultMeta,
  isSensitiveHeaderName,
  MASKED_HEADER_VALUE,
  type CaptureSection,
  type CollectorCapture,
} from "@checkstack/healthcheck-common";
import { z } from "zod";

/** Stored body cap: the runs viewer shows at most this much of a body. */
export const CAPTURE_BODY_LIMIT_BYTES = 64 * 1024;

export { isSensitiveHeaderName, MASKED_HEADER_VALUE } from "@checkstack/healthcheck-common";

/** Most images one field may capture, and the most encoded bytes they may total. */
export const CAPTURE_IMAGES_MAX_COUNT = 40;
export const CAPTURE_IMAGES_MAX_BYTES = 2 * 1024 * 1024;

const CapturedImageSchema = z.object({
  label: z.string().max(200),
  mimeType: z.enum(["image/jpeg", "image/png"]),
  base64: z.string(),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
});

/**
 * The image sections of a field that carries `x-capture-images`: its value is a
 * JSON array of images. Malformed entries are dropped, and the count and the
 * total encoded size are capped so one run can never store an unbounded blob.
 */
export function captureImages({
  field,
  value,
}: {
  field: string;
  value: string;
}): CaptureSection[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  const sections: CaptureSection[] = [];
  let total = 0;
  for (const candidate of parsed) {
    if (sections.length >= CAPTURE_IMAGES_MAX_COUNT) break;
    const image = CapturedImageSchema.safeParse(candidate);
    if (!image.success) continue;
    // Base64 encodes 3 bytes in 4 characters.
    const byteLength = Math.floor((image.data.base64.length * 3) / 4);
    if (total + byteLength > CAPTURE_IMAGES_MAX_BYTES) continue;
    total += byteLength;
    sections.push({ kind: "image", field, byteLength, ...image.data });
  }
  return sections;
}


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
    if (meta["x-uncaptured"]) continue;
    const value = result[field];
    if (meta["x-capture-images"] && typeof value === "string") {
      sections.push(...captureImages({ field, value }));
    } else if (typeof value === "string") {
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