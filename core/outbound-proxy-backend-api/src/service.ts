import { pluginMetadata } from "@checkstack/outbound-proxy-common";
import { createServiceRef } from "@checkstack/backend-api";
import type { DownloadPlan } from "@checkstack/outbound-proxy-common";

/** Progress of a verified download. */
export interface DownloadProgress {
  receivedBytes: number;
  /** The pinned size, when the caller gave one. */
  totalBytes: number | undefined;
}

/** What {@link OutboundNetworkService.fetchVerified} takes. */
export interface FetchVerifiedInput {
  /** The upstream URL (the artifact's canonical location). Mirror rules rewrite it. */
  url: string;
  /** The expected SHA-256, lower-case hex. A download that differs is discarded. */
  sha256: string;
  /** The expected size in bytes; checked while streaming. */
  size?: number;
  onProgress?: (progress: DownloadProgress) => void;
  signal?: AbortSignal;
}

/**
 * The platform's verified download service: how any feature downloads a
 * pinned artifact.
 *
 * It applies the mirror rules, the proxy, the trusted certificates and the
 * mirror credentials; retries with backoff; resumes an interrupted transfer
 * (Range, or by skipping the already delivered prefix); STREAMS (never
 * buffers); and verifies SHA-256 and size. The stream errors with a
 * `DownloadError` when the content does not match, so a consumer must treat a
 * stream error as "discard what you wrote".
 */
export interface OutboundNetworkService {
  /**
   * Start the download. Resolves once a candidate answered successfully (the
   * headers arrived), so an unreachable host, an untrusted certificate or a
   * 404 reject here with a `DownloadError`. A failure after that (a checksum
   * mismatch at the end) errors the returned stream with a `DownloadError`.
   */
  fetchVerified(input: FetchVerifiedInput): Promise<ReadableStream<Uint8Array>>;
  /** The URLs a download of `url` would try, without fetching anything. */
  planDownload(input: { url: string }): Promise<DownloadPlan>;
  /**
   * A `fetch` for small, UNPINNED calls to the public internet (an update
   * check, a usage report): the configured proxy and trusted certificates, a
   * timeout, no Checkstack auth header. With `useMirrors`, a GET is sent to the
   * matching mirror rule first (with its credentials) and falls back to the
   * original URL when fallback is allowed. The configuration is read on every
   * call, so a change applies at once on every pod.
   */
  externalFetch(
    options: ExternalFetchOptions,
  ): (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
}

/** What {@link OutboundNetworkService.externalFetch} takes. */
export interface ExternalFetchOptions {
  userAgent: string;
  timeoutMs?: number;
  /** Most of an answer that may be read (default 32 MiB). */
  maxResponseBytes?: number;
  /** Apply the mirror rules to GET requests. Default false. */
  useMirrors?: boolean;
}

/** The service ref other plugins depend on: `deps: { network: outboundNetworkRef }`. */
export const outboundNetworkRef = createServiceRef<OutboundNetworkService>({ plugin: pluginMetadata, id: "network" });
