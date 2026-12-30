import { z } from "zod";
import {
  createBoundedFetch,
  createGuardedFetch,
  LINK_LOCAL_AND_METADATA_CIDRS,
} from "@checkstack/backend-api";
import path from "node:path";

import type {
  ContainerInspectData,
  ContainerStatsData,
} from "@checkstack/healthcheck-container-common";
import { trimTrailingSlashes } from "@checkstack/common";

// ============================================================================
// CONTAINER RUNTIME REST API CLIENT
// ============================================================================
//
// Speaks the Docker Engine / Podman libpod REST API over EITHER a unix socket
// path OR an http(s) endpoint, so the operator can point it at a read-only
// socket-proxy (`http://socket-proxy:2375`) or a rootless Podman socket
// (`/run/user/1000/podman/podman.sock`) - the raw runtime socket is never
// surfaced to Checkstack. Only GET endpoints are used, so a `POST=0` proxy is
// sufficient.
//
// Transport-failure boundary (see .claude/rules/healthcheck-collectors.md):
// a network error, timeout, or a non-404 error status THROWS (the probe could
// not complete). A 404 for a missing container is a COMPLETED call and returns
// a normal result (`exists: false` / empty stats) - existence is an assertable
// metric, not a transport failure.

/**
 * A `fetch`-shaped call that also accepts Bun's `unix` socket option. Injected
 * so the client is testable without a real runtime socket.
 */
export interface ContainerFetchInit {
  signal?: AbortSignal;
  unix?: string;
}

export type ContainerFetch = (
  url: string,
  init: ContainerFetchInit,
) => Promise<Response>;

/** The guarded fetch only logs at debug; a check has no log sink for that. */
const silentLogger = {
  debug: () => {},
  info: () => {},
  warn: () => {},
  error: () => {},
};

// http(s) endpoints go through the egress guard (no cloud-metadata or
// link-local address, checked on every redirect hop). A unix socket is local.
// Both limit the size of an answer.
const guardedFetch = createGuardedFetch({
      logger: silentLogger,
      denyCidrs: LINK_LOCAL_AND_METADATA_CIDRS,
      skipDenied: true,
      // As many as the native client follows.
      maxRedirects: 20,
    });
const socketFetch = createBoundedFetch();

export const defaultContainerFetch: ContainerFetch = (url, init) =>
  init.unix === undefined ? guardedFetch(url, init) : socketFetch(url, init);

/**
 * Resolve an operator-supplied endpoint into a base URL + optional unix socket
 * path. Accepts:
 * - `http(s)://host:port` -> talked to directly (a socket-proxy over TCP).
 * - `unix:///path/to.sock` or a bare filesystem path -> a unix socket; the
 *   HTTP host is a placeholder Bun ignores when `unix` is set.
 */
export function resolveEndpoint(endpoint: string): {
  baseUrl: string;
  unixSocketPath?: string;
} {
  const trimmed = endpoint.trim();
  if (/^https?:\/\//i.test(trimmed)) {
    return { baseUrl: trimTrailingSlashes(trimmed) };
  }
  const socketPath = trimmed.startsWith("unix://")
    ? trimmed.slice("unix://".length)
    : trimmed;
  return { baseUrl: "http://localhost", unixSocketPath: socketPath };
}

/** Env var an operator sets to restrict which unix sockets checks may use. */
export const CONTAINER_SOCKET_ALLOWLIST_ENV =
  "CHECKSTACK_CONTAINER_SOCKET_ALLOWLIST";

/**
 * Read the OPT-IN unix-socket allowlist (comma-separated absolute paths).
 * Unset / blank => `undefined` = no restriction (the historical behavior).
 */
export function readContainerSocketAllowlist({
  env = process.env,
}: {
  env?: Record<string, string | undefined>;
} = {}): string[] | undefined {
  const raw = env[CONTAINER_SOCKET_ALLOWLIST_ENV]?.trim();
  if (!raw) return undefined;
  const entries = raw
    .split(",")
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0)
    .map((entry) =>
      path.posix.normalize(
        entry.startsWith("unix://") ? entry.slice("unix://".length) : entry,
      ),
    );
  return entries.length > 0 ? entries : undefined;
}

/**
 * Throw a config error when an allowlist is configured and the unix socket is
 * not on it. Only absolute paths can match; the path is normalized first so
 * `..` segments cannot escape the allowlist.
 */
export function assertUnixSocketAllowed({
  socketPath,
  allowlist,
}: {
  socketPath: string;
  allowlist: readonly string[] | undefined;
}): void {
  if (allowlist === undefined) return;
  const normalized = path.posix.normalize(socketPath);
  if (path.posix.isAbsolute(normalized) && allowlist.includes(normalized)) {
    return;
  }
  throw new Error(
    `Unix socket "${socketPath}" is not permitted: it is not listed in ${CONTAINER_SOCKET_ALLOWLIST_ENV}.`,
  );
}

/** Max bytes read from one runtime API response before JSON parsing. */
export const CONTAINER_MAX_RESPONSE_BYTES = 5 * 1024 * 1024;

/**
 * Read a response body as JSON, refusing bodies larger than `maxBytes` (a
 * transport failure) so a misbehaving or hostile endpoint cannot make the
 * probe buffer an unbounded payload.
 */
export async function readJsonCapped({
  response,
  maxBytes = CONTAINER_MAX_RESPONSE_BYTES,
}: {
  response: Response;
  maxBytes?: number;
}): Promise<unknown> {
  const tooLarge = () =>
    new Error(
      `Container runtime response exceeded the ${maxBytes}-byte limit`,
    );
  const declared = Number(response.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) {
    await response.body?.cancel().catch(() => {});
    throw tooLarge();
  }
  if (!response.body) {
    return null;
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel().catch(() => {});
      throw tooLarge();
    }
    chunks.push(value);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

// --- Response parsing schemas (subset of the Engine API we read) ---

const inspectResponseSchema = z.object({
  State: z
    .object({
      Status: z.string().optional(),
      Running: z.boolean().optional(),
      ExitCode: z.number().optional(),
      OOMKilled: z.boolean().optional(),
      Health: z.object({ Status: z.string().optional() }).optional(),
    })
    .optional(),
  RestartCount: z.number().optional(),
});

const statsResponseSchema = z.object({
  cpu_stats: z
    .object({
      cpu_usage: z
        .object({
          total_usage: z.number().optional(),
          percpu_usage: z.array(z.number()).optional(),
        })
        .optional(),
      system_cpu_usage: z.number().optional(),
      online_cpus: z.number().optional(),
    })
    .optional(),
  precpu_stats: z
    .object({
      cpu_usage: z.object({ total_usage: z.number().optional() }).optional(),
      system_cpu_usage: z.number().optional(),
    })
    .optional(),
  memory_stats: z
    .object({
      usage: z.number().optional(),
      limit: z.number().optional(),
      stats: z
        .object({
          total_inactive_file: z.number().optional(),
          inactive_file: z.number().optional(),
          cache: z.number().optional(),
        })
        .optional(),
    })
    .optional(),
});

type StatsResponse = z.infer<typeof statsResponseSchema>;

/**
 * Docker's documented CPU-percent formula. Returns undefined when the deltas
 * are not measurable (e.g. a stopped container, or a single-read snapshot).
 */
export function computeCpuPercent(stats: StatsResponse): number | undefined {
  const cpu = stats.cpu_stats;
  const precpu = stats.precpu_stats;
  const cpuTotal = cpu?.cpu_usage?.total_usage;
  const preTotal = precpu?.cpu_usage?.total_usage;
  const system = cpu?.system_cpu_usage;
  const preSystem = precpu?.system_cpu_usage;
  if (
    cpuTotal === undefined ||
    preTotal === undefined ||
    system === undefined ||
    preSystem === undefined
  ) {
    return undefined;
  }
  const cpuDelta = cpuTotal - preTotal;
  const systemDelta = system - preSystem;
  if (systemDelta <= 0 || cpuDelta < 0) {
    return undefined;
  }
  const onlineCpus =
    cpu?.online_cpus ?? cpu?.cpu_usage?.percpu_usage?.length ?? 1;
  return (cpuDelta / systemDelta) * onlineCpus * 100;
}

/**
 * The part of the reported usage that is page cache the kernel can take back at
 * any time. Same choice as `docker stats`: `total_inactive_file` on cgroup v1,
 * `inactive_file` on cgroup v2. `cache` covers engines that report only that.
 */
function reclaimableBytes(stats: StatsResponse): number {
  const memory = stats.memory_stats?.stats;
  return memory?.total_inactive_file ?? memory?.inactive_file ?? memory?.cache ?? 0;
}

/**
 * Distil a stats response into the assertable memory/cpu metrics. Reclaimable
 * page cache does not count as used memory (matching `docker stats`).
 */
export function distillStats(stats: StatsResponse): ContainerStatsData {
  const cpuPercent = computeCpuPercent(stats);
  const rawUsage = stats.memory_stats?.usage;
  const reclaimable = reclaimableBytes(stats);
  // Like `docker stats`, a value that cannot be a part of the usage is ignored.
  const memoryUsageBytes =
    rawUsage !== undefined && reclaimable < rawUsage
      ? rawUsage - reclaimable
      : rawUsage;
  const memoryLimitBytes = stats.memory_stats?.limit;
  const memoryPercent =
    memoryUsageBytes !== undefined &&
    memoryLimitBytes !== undefined &&
    memoryLimitBytes > 0
      ? (memoryUsageBytes / memoryLimitBytes) * 100
      : undefined;
  return {
    cpuPercent,
    memoryUsageBytes,
    memoryLimitBytes,
    memoryPercent,
  };
}

export interface RuntimeApi {
  /** Verify the runtime endpoint is reachable. Throws on transport failure. */
  ping(): Promise<void>;
  /** Inspect the bound container. A 404 returns `{ exists: false }`. */
  inspect(): Promise<ContainerInspectData>;
  /** Snapshot stats for the bound container. A 404 returns empty stats. */
  stats(): Promise<ContainerStatsData>;
}

/**
 * Build a {@link RuntimeApi} bound to one container against one endpoint.
 */
export function createRuntimeApi({
  endpoint,
  container,
  timeoutMs,
  fetchImpl = defaultContainerFetch,
  socketAllowlist = readContainerSocketAllowlist(),
  maxResponseBytes = CONTAINER_MAX_RESPONSE_BYTES,
  signal,
}: {
  endpoint: string;
  container: string;
  timeoutMs: number;
  fetchImpl?: ContainerFetch;
  /**
   * Allowed unix-socket paths. Defaults to the operator's
   * `CHECKSTACK_CONTAINER_SOCKET_ALLOWLIST`; `undefined` = unrestricted.
   */
  socketAllowlist?: readonly string[];
  /** Max bytes read from one response (default 5 MiB). */
  maxResponseBytes?: number;
  /** Optional run-level abort signal (executor hard timeout). */
  signal?: AbortSignal;
}): RuntimeApi {
  const { baseUrl, unixSocketPath } = resolveEndpoint(endpoint);
  if (unixSocketPath !== undefined) {
    assertUnixSocketAllowed({
      socketPath: unixSocketPath,
      allowlist: socketAllowlist,
    });
  }
  const encoded = encodeURIComponent(container);
  const readJson = (response: Response) =>
    readJsonCapped({ response, maxBytes: maxResponseBytes });

  const request = async (pathAndQuery: string): Promise<Response> => {
    const timeoutSignal = AbortSignal.timeout(timeoutMs);
    const init: ContainerFetchInit = {
      signal: signal ? AbortSignal.any([timeoutSignal, signal]) : timeoutSignal,
    };
    if (unixSocketPath !== undefined) {
      init.unix = unixSocketPath;
    }
    return fetchImpl(`${baseUrl}${pathAndQuery}`, init);
  };

  return {
    async ping(): Promise<void> {
      const response = await request("/_ping");
      if (!response.ok) {
        throw new Error(
          `Container runtime endpoint returned ${response.status} for /_ping (is the socket-proxy running and reachable?)`,
        );
      }
    },

    async inspect(): Promise<ContainerInspectData> {
      const response = await request(`/containers/${encoded}/json`);
      if (response.status === 404) {
        return { exists: false };
      }
      if (!response.ok) {
        throw new Error(
          `Container inspect failed with status ${response.status}`,
        );
      }
      const parsed = inspectResponseSchema.safeParse(await readJson(response));
      if (!parsed.success) {
        throw new Error("Unexpected container inspect response shape");
      }
      const state = parsed.data.State;
      return {
        exists: true,
        state: state?.Status,
        running: state?.Running,
        health: state?.Health?.Status,
        exitCode: state?.ExitCode,
        restartCount: parsed.data.RestartCount,
        oomKilled: state?.OOMKilled,
      };
    },

    async stats(): Promise<ContainerStatsData> {
      const response = await request(`/containers/${encoded}/stats?stream=false`);
      if (response.status === 404) {
        return {};
      }
      if (!response.ok) {
        throw new Error(
          `Container stats failed with status ${response.status}`,
        );
      }
      const parsed = statsResponseSchema.safeParse(await readJson(response));
      if (!parsed.success) {
        return {};
      }
      return distillStats(parsed.data);
    },
  };
}
