import path from "node:path";
import type { Subprocess } from "bun";
import { extractErrorMessage } from "@checkstack/common";
import {
  BACKEND_PORT,
  BASE_URL,
  INSTANCE_NAMESPACE,
  PUBLIC_ORIGIN,
  REPO_ROOT,
  SATELLITE_RECEIVER_PORT,
  SATELLITE_SYSLOG_PORT,
} from "./config.ts";
import type { SatelliteCredentials } from "./seed/types.ts";

/**
 * Boot the real Checkstack backend as its own process against the throwaway
 * seed database, serving the built SPA same-origin.
 *
 * The backend is a Bun default-export server (`export default { port, fetch }`),
 * which Bun only auto-starts when the module is the entrypoint - so we spawn it
 * rather than import it (importing would run init without opening the port).
 * It reads DATABASE_URL at import time and runs boot-time migrations, so the
 * caller must pass the connection string for an already-created database.
 */
export interface BackendHandle {
  readonly process: Subprocess;
  stop(): Promise<void>;
}

export async function bootBackend({
  databaseUrl,
}: {
  databaseUrl: string;
}): Promise<BackendHandle> {
  const proc = Bun.spawn({
    cmd: ["bun", path.join("core", "backend", "src", "index.ts")],
    cwd: REPO_ROOT,
    stdio: ["inherit", "inherit", "inherit"],
    env: {
      ...process.env,
      DATABASE_URL: databaseUrl,
      PORT: String(BACKEND_PORT),
      // The origin the browser and every shown URL use (API docs, links). The
      // capturer serves it from this local backend; see config.ts.
      BASE_URL: PUBLIC_ORIGIN,
      INTERNAL_URL: BASE_URL,
      CHECKSTACK_FRONTEND_DIST: path.join(REPO_ROOT, "core", "frontend", "dist"),
      // Namespace shared infra (redis/BullMQ keys) so this throwaway instance
      // never collides with a running dev instance on the same redis.
      CHECKSTACK_INSTANCE_NAMESPACE: INSTANCE_NAMESPACE,
      // Never report usage from a screenshot run, and keep the first-admin
      // consent dialog out of the captures.
      CHECKSTACK_USAGE_REPORTING: "off",
      // Real onboarding + session auth (NOT dev-auth): the seeded admin is a
      // real, nicely-named user so the navbar avatar and profile screens look
      // production-real. LOG_LEVEL is quieted to keep the boot log readable.
      LOG_LEVEL: process.env.SHOTS_LOG_LEVEL ?? "warn",
    },
  });

  await waitForReady();
  return {
    process: proc,
    async stop() {
      proc.kill();
      await proc.exited;
    },
  };
}

/**
 * Boot a real satellite agent against the local backend as the seeded "EU
 * West" satellite, advertising every capability, so the satellites screen
 * shows it online. Its receivers listen on loopback only.
 */
export async function bootSatellite({
  credentials,
}: {
  credentials: SatelliteCredentials;
}): Promise<BackendHandle> {
  const proc = Bun.spawn({
    cmd: ["bun", path.join("core", "satellite", "src", "index.ts")],
    cwd: REPO_ROOT,
    stdio: ["inherit", "inherit", "inherit"],
    env: {
      ...process.env,
      CHECKSTACK_CORE_URL: BASE_URL,
      CHECKSTACK_SATELLITE_CLIENT_ID: credentials.clientId,
      CHECKSTACK_SATELLITE_TOKEN: credentials.token,
      CHECKSTACK_SATELLITE_TELEMETRY_PULL: "1",
      CHECKSTACK_SATELLITE_LOG_RECEIVERS: "1",
      CHECKSTACK_SATELLITE_TRACE_RECEIVERS: "1",
      CHECKSTACK_SATELLITE_SYSLOG: "1",
      CHECKSTACK_SATELLITE_RECEIVER_HOST: "127.0.0.1",
      CHECKSTACK_SATELLITE_RECEIVER_PORT: String(SATELLITE_RECEIVER_PORT),
      CHECKSTACK_SATELLITE_SYSLOG_HOST: "127.0.0.1",
      CHECKSTACK_SATELLITE_SYSLOG_PORT: String(SATELLITE_SYSLOG_PORT),
    },
  });
  return {
    process: proc,
    async stop() {
      proc.kill();
      await proc.exited;
    },
  };
}

/** Poll `/.checkstack/ready` until the backend reports plugins initialized. */
async function waitForReady({
  timeoutMs = 180_000,
  intervalMs = 1000,
}: { timeoutMs?: number; intervalMs?: number } = {}): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  const url = `${BASE_URL}/.checkstack/ready`;
  let lastError = "";
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
      lastError = `status ${res.status}`;
    } catch (error) {
      lastError = extractErrorMessage(error);
    }
    await Bun.sleep(intervalMs);
  }
  throw new Error(
    `Backend did not become ready at ${url} within ${timeoutMs}ms (last: ${lastError})`,
  );
}
