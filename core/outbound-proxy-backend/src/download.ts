import { createHash } from "node:crypto";
import {
  DownloadError,
  type DownloadProgress,
  type FetchVerifiedInput,
} from "@checkstack/outbound-proxy-backend-api";
import type {
  DownloadAttempt,
  DownloadErrorKind,
  MirrorRule,
  PlannedCandidate,
} from "@checkstack/outbound-proxy-common";
import {
  classifyStatus,
  classifyTransportError,
  type ClassifiedError,
} from "./classify";
import type { ConfigLoader, NetworkConfig } from "./network-config";
import { candidatesFor, TransportFailure, type Transport } from "./transport";

/** Retry / timeout tuning. Injectable so tests run fast. */
export interface DownloadTuning {
  /** Attempts per candidate URL before moving to the next one. */
  maxAttemptsPerCandidate: number;
  /** Resumes in a row that bring no new bytes before giving up. */
  maxResumes: number;
  baseDelayMs: number;
  maxDelayMs: number;
  /** Time to the response headers. */
  connectTimeoutMs: number;
  /** Longest wait for the next chunk of a body. */
  stallTimeoutMs: number;
}

export const DEFAULT_TUNING: DownloadTuning = {
  maxAttemptsPerCandidate: 3,
  maxResumes: 5,
  baseDelayMs: 500,
  maxDelayMs: 8000,
  connectTimeoutMs: 30_000,
  stallTimeoutMs: 60_000,
};

const SHA256_HEX = /^[0-9a-f]{64}$/;

/** A mirror credential header for a rule's resolved secret. */
export function credentialHeader({
  rule,
  secretValue,
}: {
  rule: Pick<MirrorRule, "credentialsScheme">;
  secretValue: string;
}): { name: "authorization"; value: string } {
  const value = secretValue.trim();
  return rule.credentialsScheme === "bearer"
    ? { name: "authorization", value: `Bearer ${value}` }
    : {
        name: "authorization",
        value: `Basic ${Buffer.from(value).toString("base64")}`,
      };
}

/** Exponential backoff with jitter. */
export function backoffDelay({
  attempt,
  tuning,
  random = Math.random,
}: {
  attempt: number;
  tuning: Pick<DownloadTuning, "baseDelayMs" | "maxDelayMs">;
  random?: () => number;
}): number {
  const exponential = Math.min(
    tuning.maxDelayMs,
    tuning.baseDelayMs * 2 ** attempt,
  );
  return Math.round(exponential * (0.5 + random() / 2));
}

/** An opened, successful response of one candidate. */
interface Opened {
  response: Response;
  candidate: PlannedCandidate;
  /** The first byte index the response body starts at. */
  start: number;
}

export interface DownloaderDeps {
  loadConfig: ConfigLoader;
  transport: Transport;
  /** The credential for a rule: resolves its secret to a header. */
  resolveCredential: (input: {
    rule: MirrorRule;
  }) => Promise<{ name: string; value: string }>;
  /** Read per request (the release version is only known at run time). */
  userAgent: () => string;
  tuning?: DownloadTuning;
  sleep?: (ms: number) => Promise<void>;
}

/** Shape of what the download engine exposes to the probes too. */
export interface RequestOutcome {
  ok: boolean;
  status?: number;
  error?: ClassifiedError;
  response?: Response;
}

export function createDownloader({
  loadConfig,
  transport,
  resolveCredential,
  userAgent,
  tuning = DEFAULT_TUNING,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
}: DownloaderDeps) {
  /** Headers for a candidate: user agent, no compression, mirror credentials. */
  async function headersFor({
    candidate,
    config,
    range,
  }: {
    candidate: PlannedCandidate;
    config: NetworkConfig;
    range?: number;
  }): Promise<{
    headers: Record<string, string>;
    credentialHeaders: string[];
  }> {
    const headers: Record<string, string> = {
      "user-agent": userAgent(),
      // Identity coding keeps Content-Length and Range byte-exact.
      "accept-encoding": "identity",
    };
    const credentialHeaders: string[] = [];
    if (range !== undefined && range > 0) headers.range = `bytes=${range}-`;
    const rule = config.rules.find((r) => r.id === candidate.ruleId);
    if (rule?.credentialsSecretName !== undefined) {
      const credential = await resolveCredential({ rule });
      headers[credential.name] = credential.value;
      credentialHeaders.push(credential.name);
    }
    return { headers, credentialHeaders };
  }

  /** One request to a candidate, raced against the connect timeout and the caller's signal. */
  async function requestCandidate({
    candidate,
    config,
    method,
    range,
    signal,
  }: {
    candidate: PlannedCandidate;
    config: NetworkConfig;
    method: "GET" | "HEAD";
    range?: number;
    signal: AbortSignal | undefined;
  }): Promise<RequestOutcome & { viaProxy: boolean }> {
    let viaProxy = false;
    const connect = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const { headers, credentialHeaders } = await headersFor({
        candidate,
        config,
        range,
      });
      timer = setTimeout(
        () => connect.abort(new DOMException("No answer.", "TimeoutError")),
        tuning.connectTimeoutMs,
      );
      const result = await transport.request({
        config,
        request: {
          url: candidate.url,
          method,
          headers,
          signal:
            signal === undefined
              ? connect.signal
              : AbortSignal.any([signal, connect.signal]),
          credentialHeaders,
        },
      });
      viaProxy = result.viaProxy;
      return {
        ok: true,
        status: result.response.status,
        response: result.response,
        viaProxy,
      };
    } catch (error) {
      if (error instanceof CredentialError) {
        return {
          ok: false,
          error: { kind: "config", message: error.message, retriable: false },
          viaProxy,
        };
      }
      if (error instanceof TransportFailure) {
        return {
          ok: false,
          error: classifyTransportError({
            error: error.original,
            viaProxy: error.viaProxy,
          }),
          viaProxy: error.viaProxy,
        };
      }
      return {
        ok: false,
        error: classifyTransportError({ error, viaProxy }),
        viaProxy,
      };
    } finally {
      // The signal also covers the body, which has its own stall timeout.
      clearTimeout(timer);
    }
  }

  /**
   * Find the first candidate that answers successfully, with retries and
   * fallback. `from` > 0 asks for a resume (Range); a 200 answer then carries
   * the whole file and the caller skips the delivered prefix.
   */
  async function open({
    input,
    config,
    candidates,
    from,
    attempts,
    signal,
  }: {
    input: FetchVerifiedInput;
    config: NetworkConfig;
    candidates: PlannedCandidate[];
    from: number;
    attempts: DownloadAttempt[];
    signal: AbortSignal | undefined;
  }): Promise<Opened> {
    for (const candidate of candidates) {
      for (
        let attempt = 0;
        attempt < tuning.maxAttemptsPerCandidate;
        attempt += 1
      ) {
        if (signal?.aborted)
          throw failure({ input, candidate, attempts, error: aborted() });
        const outcome = await requestCandidate({
          candidate,
          config,
          method: "GET",
          range: from,
          signal,
        });
        let error = outcome.error;
        if (outcome.response !== undefined) {
          const { response } = outcome;
          const status = response.status;
          if (status === 200 || (status === 206 && from > 0)) {
            const mismatch = sizeMismatch({ response, size: input.size, from });
            if (mismatch === undefined) {
              return { response, candidate, start: status === 206 ? from : 0 };
            }
            await response.body?.cancel();
            error = mismatch;
          } else if (status === 416 && from > 0) {
            // Range not satisfiable: the file changed or the server is odd.
            await response.body?.cancel();
            error = {
              kind: "http",
              message: "The server refused the resume range (416).",
              retriable: false,
            };
          } else {
            await response.body?.cancel();
            error = classifyStatus({ status });
          }
          attempts.push(toAttempt({ candidate, error, status }));
        } else if (error) {
          attempts.push(toAttempt({ candidate, error }));
        }
        if (error === undefined) continue;
        if (error.kind === "aborted")
          throw failure({ input, candidate, attempts, error });
        if (!error.retriable || attempt === tuning.maxAttemptsPerCandidate - 1)
          break;
        await sleep(backoffDelay({ attempt, tuning }));
      }
    }
    const last = attempts.at(-1);
    const lastCandidate =
      candidates.find((c) => c.url === last?.url) ?? candidates[0];
    throw failure({
      input,
      candidate: lastCandidate!,
      attempts,
      error: {
        kind: last?.kind ?? "connect",
        message: last?.message ?? "No URL could be tried.",
        retriable: false,
      },
      status: last?.status,
    });
  }

  async function fetchVerified(
    input: FetchVerifiedInput,
  ): Promise<ReadableStream<Uint8Array>> {
    const sha256 = input.sha256.toLowerCase();
    if (!SHA256_HEX.test(sha256)) {
      throw new DownloadError({
        kind: "config",
        message: "The pinned SHA-256 must be 64 lower-case hex characters.",
        effectiveUrl: input.url,
        originalUrl: input.url,
      });
    }
    if (!/^https?:\/\//i.test(input.url)) {
      throw new DownloadError({
        kind: "config",
        message: "Only http:// and https:// URLs can be downloaded.",
        effectiveUrl: input.url,
        originalUrl: input.url,
      });
    }
    const config = await loadConfig();
    const candidates = candidatesFor({ url: input.url, config });
    const attempts: DownloadAttempt[] = [];
    const hash = createHash("sha256");
    let delivered = 0;
    let resumes = 0;
    let current = await open({
      input,
      config,
      candidates,
      from: 0,
      attempts,
      signal: input.signal,
    });
    let reader = current.response.body!.getReader();
    // Bytes of the current response still to skip (a resume answered 200).
    let skip = 0;

    const progress = () => {
      const report: DownloadProgress = {
        receivedBytes: delivered,
        totalBytes: input.size,
      };
      input.onProgress?.(report);
    };

    async function readChunk(): Promise<ChunkResult> {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const stalled = new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          const error = new Error(`No data for ${tuning.stallTimeoutMs} ms.`);
          error.name = "TimeoutError";
          reject(error);
        }, tuning.stallTimeoutMs);
      });
      try {
        return await Promise.race([reader.read(), stalled]);
      } finally {
        clearTimeout(timer);
      }
    }

    function finish(): DownloadError | undefined {
      if (input.size !== undefined && delivered !== input.size) {
        return failure({
          input,
          candidate: current.candidate,
          attempts,
          error: {
            kind: "size-mismatch",
            message: `Received ${delivered} bytes, expected ${input.size}.`,
            retriable: false,
          },
        });
      }
      const digest = hash.copy().digest("hex");
      if (digest !== sha256) {
        return failure({
          input,
          candidate: current.candidate,
          attempts,
          error: {
            kind: "checksum-mismatch",
            message: `SHA-256 is ${digest}, expected ${sha256}.`,
            retriable: false,
          },
        });
      }
      return undefined;
    }

    return new ReadableStream<Uint8Array>({
      async pull(controller) {
        for (;;) {
          if (input.signal?.aborted) {
            controller.error(
              failure({
                input,
                candidate: current.candidate,
                attempts,
                error: aborted(),
              }),
            );
            return;
          }
          let result: ChunkResult;
          try {
            result = await readChunk();
          } catch (error) {
            const classified = classifyTransportError({
              error,
              viaProxy: false,
            });
            if (classified.kind === "aborted" || resumes >= tuning.maxResumes) {
              await reader.cancel().catch(() => {});
              controller.error(
                failure({
                  input,
                  candidate: current.candidate,
                  attempts: [
                    ...attempts,
                    toAttempt({
                      candidate: current.candidate,
                      error: classified,
                    }),
                  ],
                  error: classified,
                }),
              );
              return;
            }
            resumes += 1;
            await reader.cancel().catch(() => {});
            await sleep(backoffDelay({ attempt: resumes - 1, tuning }));
            try {
              current = await open({
                input,
                config,
                candidates: [
                  current.candidate,
                  ...candidates.filter((c) => c.url !== current.candidate.url),
                ],
                from: delivered,
                attempts,
                signal: input.signal,
              });
            } catch (openError) {
              controller.error(openError);
              return;
            }
            reader = current.response.body!.getReader();
            skip = current.start === 0 ? delivered : 0;
            continue;
          }
          if (result.done) {
            const problem = finish();
            if (problem) controller.error(problem);
            else controller.close();
            return;
          }
          let chunk = result.value ?? new Uint8Array();
          if (skip > 0) {
            if (chunk.byteLength <= skip) {
              skip -= chunk.byteLength;
              continue;
            }
            chunk = chunk.subarray(skip);
            skip = 0;
          }
          if (
            input.size !== undefined &&
            delivered + chunk.byteLength > input.size
          ) {
            await reader.cancel().catch(() => {});
            controller.error(
              failure({
                input,
                candidate: current.candidate,
                attempts,
                error: {
                  kind: "size-mismatch",
                  message: `The server sent more than the pinned ${input.size} bytes.`,
                  retriable: false,
                },
              }),
            );
            return;
          }
          hash.update(chunk);
          delivered += chunk.byteLength;
          resumes = 0;
          controller.enqueue(chunk);
          progress();
          return;
        }
      },
      async cancel() {
        await reader.cancel().catch(() => {});
      },
    });
  }

  /** HEAD one candidate (falls back to a one-byte GET when HEAD is refused). */
  async function probe({
    candidate,
    config,
    signal,
  }: {
    candidate: PlannedCandidate;
    config: NetworkConfig;
    signal?: AbortSignal;
  }): Promise<{ ok: boolean; status?: number; error?: ClassifiedError }> {
    let outcome = await requestCandidate({
      candidate,
      config,
      method: "HEAD",
      signal,
    });
    if (
      outcome.response &&
      (outcome.response.status === 405 || outcome.response.status === 501)
    ) {
      await outcome.response.body?.cancel();
      outcome = await requestCandidate({
        candidate,
        config,
        method: "GET",
        range: undefined,
        signal,
      });
    }
    if (outcome.response) {
      const { status } = outcome.response;
      await outcome.response.body?.cancel();
      if (status >= 200 && status < 300) return { ok: true, status };
      return { ok: false, status, error: classifyStatus({ status }) };
    }
    return { ok: false, error: outcome.error };
  }

  return { fetchVerified, probe };
}

/** One read of a body stream. */
interface ChunkResult {
  done: boolean;
  value?: Uint8Array;
}

/** Raised when a rule's credential cannot be resolved. */
export class CredentialError extends Error {}

function aborted(): ClassifiedError {
  return {
    kind: "aborted",
    message: "The download was canceled.",
    retriable: false,
  };
}

function toAttempt({
  candidate,
  error,
  status,
}: {
  candidate: PlannedCandidate;
  error: ClassifiedError;
  status?: number;
}): DownloadAttempt {
  return {
    url: candidate.url,
    ...(candidate.ruleId === undefined
      ? {}
      : { mirrorRuleId: candidate.ruleId }),
    direct: candidate.direct,
    kind: error.kind,
    ...(status === undefined ? {} : { status }),
    message: error.message,
  };
}

function failure({
  input,
  candidate,
  attempts,
  error,
  status,
}: {
  input: FetchVerifiedInput;
  candidate: PlannedCandidate;
  attempts: readonly DownloadAttempt[];
  error: ClassifiedError;
  status?: number | undefined;
}): DownloadError {
  return new DownloadError({
    kind: error.kind as DownloadErrorKind,
    message: `Download of ${input.url} failed (${error.kind}): ${error.message}`,
    effectiveUrl: candidate.url,
    originalUrl: input.url,
    ...(candidate.ruleId === undefined
      ? {}
      : { mirrorRuleId: candidate.ruleId }),
    ...(status === undefined ? {} : { status }),
    attempts: [...attempts],
  });
}

/** A response whose Content-Length contradicts the pinned size (when it is exact). */
function sizeMismatch({
  response,
  size,
  from,
}: {
  response: Response;
  size: number | undefined;
  from: number;
}): ClassifiedError | undefined {
  if (size === undefined) return undefined;
  if (response.headers.get("content-encoding") !== null) return undefined;
  const length = Number(response.headers.get("content-length"));
  if (!Number.isFinite(length) || length <= 0) return undefined;
  const expected = response.status === 206 ? size - from : size;
  if (length === expected) return undefined;
  return {
    kind: "size-mismatch",
    message: `The server announces ${length} bytes, expected ${expected}.`,
    retriable: false,
  };
}
