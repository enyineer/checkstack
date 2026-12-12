/**
 * Pure formatting helpers for the result viewer: sizes, ANSI stripping, hex
 * previews, inline truncation and section tab labels.
 */
import type { ResultSection } from "@checkstack/common";

const UNITS = ["B", "KB", "MB", "GB"] as const;

/** Human size: 0 B, 512 B, 184 KB, 18.2 MB (1 KB = 1024 B). */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "0 B";
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < UNITS.length - 1) {
    value /= 1024;
    unit += 1;
  }
  if (unit === 0) return `${value} B`;
  const rounded = value >= 100 ? Math.round(value) : Math.round(value * 10) / 10;
  return `${rounded} ${UNITS[unit]}`;
}

// CSI / OSC escape sequences (colors, cursor moves, hyperlinks).
const ANSI_PATTERN = new RegExp(
  String.raw`\u001B(?:\[[0-?]*[ -/]*[@-~]|\][^\u0007\u001B]*(?:\u0007|\u001B\\)|[@-Z\\-_])`,
  "g",
);

/** Remove ANSI escape codes; output is shown as text, never interpreted. */
export function stripAnsi(text: string): string {
  return text.replaceAll(ANSI_PATTERN, "");
}

/** Decode base64 to bytes without Node Buffer (works in the browser). */
export function base64ToBytes(base64: string): Uint8Array {
  try {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.codePointAt(i) ?? 0;
    return bytes;
  } catch {
    return new Uint8Array();
  }
}

export interface HexRow {
  offset: string;
  hex: string;
  ascii: string;
}

/** Classic hex dump rows: offset, 16 hex bytes, printable ASCII. */
export function hexPreview({
  bytes,
  limit = 256,
}: {
  bytes: Uint8Array;
  limit?: number;
}): HexRow[] {
  const rows: HexRow[] = [];
  const end = Math.min(bytes.length, limit);
  for (let start = 0; start < end; start += 16) {
    const slice = [...bytes.subarray(start, Math.min(start + 16, end))];
    rows.push({
      offset: start.toString(16).padStart(8, "0"),
      hex: slice.map((b) => b.toString(16).padStart(2, "0")).join(" "),
      ascii: slice
        .map((b) => (b >= 0x20 && b < 0x7F ? String.fromCodePoint(b) : "."))
        .join(""),
    });
  }
  return rows;
}

export const INLINE_STRING_LIMIT = 500;

/** Truncate a long inline string ("show all" reveals the rest). */
export function truncateInline({
  text,
  limit = INLINE_STRING_LIMIT,
}: {
  text: string;
  limit?: number;
}): { text: string; truncated: boolean; hiddenChars: number } {
  if (text.length <= limit) return { text, truncated: false, hiddenChars: 0 };
  return {
    text: text.slice(0, limit),
    truncated: true,
    hiddenChars: text.length - limit,
  };
}

export type BodyFormat = "json" | "xml" | "text";

/** Guess a body's format from its content type, falling back to sniffing. */
export function sniffBodyFormat({
  contentType,
  text,
}: {
  contentType?: string;
  text: string;
}): BodyFormat {
  const type = contentType?.toLowerCase() ?? "";
  if (type.includes("json")) return "json";
  if (type.includes("xml")) return "xml";
  if (type.includes("html")) return "text";
  const head = text.trimStart().slice(0, 1);
  if (head === "{" || head === "[") return "json";
  if (head === "<") return "xml";
  return "text";
}

const FORMAT_LABEL: Record<BodyFormat, string> = {
  json: "JSON",
  xml: "XML",
  text: "Text",
};

/** Tab label with kind and size: "Body · JSON · 184 KB", "Headers · 12". */
export function sectionTabLabel(section: ResultSection): string {
  switch (section.kind) {
    case "body": {
      const format = section.binary
        ? "Binary"
        : FORMAT_LABEL[
            sniffBodyFormat({ contentType: section.contentType, text: section.text })
          ];
      return `${section.label} · ${format} · ${formatBytes(section.byteLength)}`;
    }
    case "headers": {
      return `${section.label} · ${section.entries.length}`;
    }
    case "stream": {
      const lines = section.text === "" ? 0 : toLines(section.text).length;
      return `${section.label} · ${lines} line${lines === 1 ? "" : "s"}`;
    }
    case "value": {
      return section.label;
    }
  }
}

/** Banner text for a truncated body/stream, or undefined when complete. */
export function truncationNotice({
  truncatedAt,
  byteLength,
}: {
  truncatedAt?: number;
  byteLength?: number;
}): string | undefined {
  if (truncatedAt === undefined) return undefined;
  if (byteLength === undefined) {
    return `Showing the first ${formatBytes(truncatedAt)}`;
  }
  return `Showing the first ${formatBytes(truncatedAt)} of ${formatBytes(byteLength)}`;
}

/** Split text into display lines (CRLF safe). */
export function toLines(text: string): string[] {
  return text.replaceAll("\r\n", "\n").split("\n");
}

/**
 * A number as the result viewer shows it: JSON-like (no grouping, so it reads
 * like the raw payload), without binary floating-point noise. A computed
 * percentile such as `407.3999999999995` shows as `407.4`; 12 significant
 * digits keep every real digit a metric carries. Pure.
 */
export function displayNumber(value: number): string {
  if (!Number.isFinite(value) || Number.isInteger(value)) return JSON.stringify(value) ?? String(value);
  return String(Number(value.toPrecision(12)));
}
