/**
 * Chrome DevTools Recorder JSON format.
 * Reference: https://developer.chrome.com/docs/devtools/recorder/reference
 * (schema: https://github.com/puppeteer/replay/blob/main/docs/api/modules/Schema.md)
 *
 * We read the format defensively (everything is `unknown` until narrowed): the
 * Recorder evolves, and users paste exports from many Chrome versions.
 */

export interface RecorderViewport {
  width: number;
  height: number;
  isMobile?: boolean;
}

export interface ImportWarning {
  /** Index of the Recorder step the warning is about (when applicable). */
  recorderIndex?: number;
  /** The Recorder step `type`. */
  recorderType?: string;
  message: string;
}

export function asRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

export function asString(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

export function asNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value)
    ? value
    : undefined;
}
