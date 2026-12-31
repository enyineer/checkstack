import {
  downloadErrorHint,
  type DownloadAttempt,
  type DownloadErrorKind,
} from "@checkstack/outbound-proxy-common";

/**
 * The typed failure of a verified download. It names what was tried, so an
 * admin can act on it: the effective URL of the LAST attempt, whether a mirror
 * was involved, what went wrong (`kind`) and the next step (`hint`).
 */
export class DownloadError extends Error {
  readonly kind: DownloadErrorKind;
  /** The URL of the last attempt (the mirror URL when a mirror was used). */
  readonly effectiveUrl: string;
  /** The URL that was asked for. */
  readonly originalUrl: string;
  /** The mirror rule that produced the effective URL, when one did. */
  readonly mirrorRuleId: string | undefined;
  /** HTTP status of the failing response, when there was one. */
  readonly status: number | undefined;
  /** Every attempt in order. */
  readonly attempts: readonly DownloadAttempt[];
  readonly hint: string;

  constructor({
    kind,
    message,
    effectiveUrl,
    originalUrl,
    mirrorRuleId,
    status,
    attempts = [],
    cause,
  }: {
    kind: DownloadErrorKind;
    message: string;
    effectiveUrl: string;
    originalUrl: string;
    mirrorRuleId?: string;
    status?: number;
    attempts?: readonly DownloadAttempt[];
    cause?: unknown;
  }) {
    super(message, cause === undefined ? undefined : { cause });
    this.name = "DownloadError";
    this.kind = kind;
    this.effectiveUrl = effectiveUrl;
    this.originalUrl = originalUrl;
    this.mirrorRuleId = mirrorRuleId;
    this.status = status;
    this.attempts = attempts;
    this.hint = downloadErrorHint({ kind });
  }

  /** True when a mirror rule produced the effective URL. */
  get mirrorUsed(): boolean {
    return this.mirrorRuleId !== undefined;
  }
}
