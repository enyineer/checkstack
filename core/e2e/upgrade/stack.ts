/**
 * The throwaway Docker stack of the upgrade test: one Postgres, one Redis and
 * any number of Checkstack containers (old or new image) sharing them. Every
 * lane of the test has its own.
 *
 * Everything created here carries one run id in its name, and `close()` removes
 * all of it including the anonymous volumes, so a failed run leaves nothing
 * behind. The app reaches the services through host.docker.internal (like
 * scripts/smoke-image.sh): the images do not resolve container names of a
 * user-defined network.
 */
import path from "node:path";

const REPO_ROOT = path.resolve(import.meta.dir, "..", "..", "..");
const SECCOMP = path.join(REPO_ROOT, "deploy/seccomp/checkstack-userns.json");
export const POSTGRES_IMAGE =
  "postgres:16-alpine@sha256:32d89e53fae4fdd5b1dfc4d5b3bab30ddc63bc11828467ac89f80e4fcb9ae585";
export const REDIS_IMAGE =
  "redis:7-alpine@sha256:7f7d30b7fdd09467bac58198a1f166dd69789d348d4fe859cccb20e0cf287fbe";
/** Docker Desktop reaches a loopback-published port, a Linux bridge does not. */
const BIND = process.platform === "linux" ? "0.0.0.0" : "127.0.0.1";

/** Deterministic, NON-SECRET values: the backend only needs some key. */
const ENCRYPTION_KEY = "ab".repeat(32);
const AUTH_SECRET = "upgrade-test-deterministic-secret-0123456789";

export async function docker({
  args,
  allowFailure = false,
}: {
  args: string[];
  allowFailure?: boolean;
}): Promise<string> {
  const proc = Bun.spawn(["docker", ...args], { stdout: "pipe", stderr: "pipe" });
  const [out, err, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  if (code !== 0 && !allowFailure) {
    throw new Error(`docker ${args.slice(0, 3).join(" ")} failed: ${err || out}`);
  }
  return out.trim();
}

export interface Pod {
  name: string;
  baseUrl: string;
  logs(): Promise<string>;
  /** Resolves with the milliseconds from container start to ready. */
  ready(args?: { timeoutMs?: number }): Promise<number>;
  isRunning(): Promise<boolean>;
  /** SIGTERM, wait for exit, keep the container (and its logs). */
  stop(): Promise<void>;
  /** Stop (when running) and start the same container again. */
  restart(): Promise<void>;
  /** SIGKILL: a boot that dies halfway. */
  kill(): Promise<void>;
  remove(): Promise<void>;
}

/** The name containers use for the outside world (upstream.ts). */
export const UPSTREAM_HOST = "upstream.upgrade.test";

export interface Stack {
  runId: string;
  redisPort: number;
  sql(args: { text: string }): Promise<string>;
  /** Keep the current database and Redis content; call it with no pod running. */
  snapshot(args: { name: string }): Promise<void>;
  /** Put a snapshot back, so several upgrade paths start from the same data. */
  restore(args: { name: string }): Promise<void>;
  /** Start over with an empty database and Redis. */
  empty(): Promise<void>;
  redis(args: { command: string[] }): Promise<string>;
  /** Run a script with the code of an image, next to Postgres and Redis; returns what it printed. */
  runScript(args: { image: string; script: string; workdir: string; env: Record<string, string> }): Promise<string>;
  /**
   * An image of a stopped pod, to start it again later. 0.x installs a plugin
   * into the container and cannot restore it in a new one.
   */
  commit(args: { pod: Pod; label: string }): Promise<string>;
  startPod(args: {
    image: string;
    label: string;
    env?: Record<string, string>;
    /** Host port to publish on, so a restarted pod keeps its address. */
    port?: number;
    /** Give the container what the browser image needs (run-browser-checks.md). */
    browser?: boolean;
  }): Promise<Pod>;
  startSatellite(args: {
    image: string;
    label: string;
    coreUrl: string;
    clientId: string;
    token: string;
    env?: Record<string, string>;
    ports?: string[];
  }): Promise<Pod>;
  /**
   * Remove every app and satellite container, keeping Postgres and Redis.
   * `keep` sees each one that is still there first (its logs).
   */
  removePods(args: { keep: (pod: Pod) => Promise<void> }): Promise<void>;
  close(): Promise<void>;
}

export async function freePort(): Promise<number> {
  const server = Bun.serve({ port: 0, fetch: () => new Response("") });
  const port = server.port ?? 0;
  await server.stop(true);
  return port;
}

async function publishedPort({ name, port }: { name: string; port: string }): Promise<number> {
  const out = await docker({ args: ["port", name, port] });
  return Number(out.split("\n")[0]?.split(":").at(-1));
}

async function waitUntil({
  what,
  timeoutMs,
  check,
}: {
  what: string;
  timeoutMs: number;
  check: () => Promise<boolean>;
}): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await check()) return;
    await Bun.sleep(500);
  }
  throw new Error(`${what} did not happen within ${timeoutMs} ms`);
}

export async function startStack({
  runId,
  onCreated,
}: {
  runId: string;
  /** Told about the stack before anything is created, so it can be closed early. */
  onCreated: (stack: Pick<Stack, "close">) => void;
}): Promise<Stack> {
  const pg = `${runId}-pg`;
  const redis = `${runId}-redis`;
  const containers = new Set<string>();

  const committed = new Set<string>();
  const pods = new Map<string, Pod>();
  /** Container starts still running; `close` waits for them, or it misses one. */
  const starting = new Set<Promise<unknown>>();
  let closed = false;
  const run = async ({ name, args }: { name: string; args: string[] }): Promise<string> => {
    if (closed) throw new Error(`the stack is closed, ${name} is not started`);
    containers.add(name);
    const started = docker({ args });
    starting.add(started);
    try {
      return await started;
    } finally {
      starting.delete(started);
    }
  };
  const close = async (): Promise<void> => {
    closed = true;
    await Promise.allSettled(starting);
    const names = [...containers].toReversed();
    if (names.length > 0) {
      await docker({ args: ["rm", "-fv", ...names], allowFailure: true });
    }
    containers.clear();
    if (committed.size > 0) await docker({ args: ["rmi", "-f", ...committed], allowFailure: true });
    committed.clear();
  };

  onCreated({ close });

  const runningPod = ({ name, baseUrl }: { name: string; baseUrl: string }): Pod => {
    let startedAt = Date.now();
    const isRunning = async (): Promise<boolean> => {
      const state = await docker({
        args: ["inspect", "-f", "{{.State.Running}}", name],
        allowFailure: true,
      });
      return state === "true";
    };
    const logs = async (): Promise<string> => {
      const proc = Bun.spawn(["docker", "logs", name], { stdout: "pipe", stderr: "pipe" });
      const [out, err] = await Promise.all([
        new Response(proc.stdout).text(),
        new Response(proc.stderr).text(),
      ]);
      return out + err;
    };
    const pod: Pod = {
      name,
      baseUrl,
      logs,
      isRunning,
      ready: async ({ timeoutMs = 300_000 } = {}) => {
        const deadline = Date.now() + timeoutMs;
        while (Date.now() < deadline) {
          try {
            const response = await fetch(`${baseUrl}/.checkstack/ready`);
            if (response.ok) return Date.now() - startedAt;
          } catch {
            // Not listening yet.
          }
          if (!(await isRunning())) break;
          await Bun.sleep(250);
        }
        const log = await logs();
        const tail = log
          .split("\n")
          .filter((line) => !line.includes("/.checkstack/ready"))
          .slice(-60)
          .join("\n");
        throw new Error(`${name} never became ready. Last log lines:\n${tail}`);
      },
      stop: async () => {
        await docker({ args: ["stop", "-t", "40", name] });
      },
      restart: async () => {
        await docker({ args: ["stop", "-t", "40", name] });
        startedAt = Date.now();
        await docker({ args: ["start", name] });
      },
      kill: async () => {
        await docker({ args: ["kill", name], allowFailure: true });
      },
      remove: async () => {
        await docker({ args: ["rm", "-fv", name], allowFailure: true });
        containers.delete(name);
        pods.delete(name);
      },
    };
    pods.set(name, pod);
    return pod;
  };

  try {
    await run({
      name: pg,
      args: [
        "run", "-d", "--name", pg, "-p", `${BIND}::5432`,
        "-e", "POSTGRES_USER=checkstack", "-e", "POSTGRES_PASSWORD=checkstack", "-e", "POSTGRES_DB=checkstack",
        POSTGRES_IMAGE, "-c", "max_connections=300",
      ],
    });
    await run({ name: redis, args: ["run", "-d", "--name", redis, "-p", `${BIND}::6379`, REDIS_IMAGE] });
    // An IPv4 address of the host as containers see it. host.docker.internal can
    // resolve to a unique-local IPv6 address, which the egress guard of health
    // checks refuses on purpose.
    const hostEntry = await docker({
      args: ["run", "--rm", "--add-host", "gw:host-gateway", POSTGRES_IMAGE, "getent", "ahostsv4", "gw"],
    });
    const hostIp = hostEntry.split(/\s+/)[0];
    const pgPort = await publishedPort({ name: pg, port: "5432/tcp" });
    const redisPort = await publishedPort({ name: redis, port: "6379/tcp" });
    const sql = ({ text }: { text: string }): Promise<string> =>
      docker({
        args: ["exec", pg, "psql", "-U", "checkstack", "-d", "checkstack", "-v", "ON_ERROR_STOP=1", "-At", "-c", text],
      });
    await waitUntil({
      what: "Postgres accepting queries",
      timeoutMs: 60_000,
      check: async () => {
        try {
          return (await sql({ text: "select 1" })) === "1";
        } catch {
          return false;
        }
      },
    });

    const redisCli = ({ command }: { command: string[] }): Promise<string> =>
      docker({ args: ["exec", redis, "redis-cli", ...command] });
    const admin = ({ text }: { text: string }): Promise<string> =>
      docker({
        args: ["exec", pg, "psql", "-U", "checkstack", "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-At", "-c", text],
      });
    /** Redis databases of the instance (queue, cache) and where a snapshot keeps them. */
    const REDIS_DATABASES: [live: number, kept: number][] = [[0, 14], [1, 15]];
    const copyRedis = async ({ from, to }: { from: number; to: number }): Promise<void> => {
      await redisCli({ command: ["-n", String(to), "FLUSHDB"] });
      await redisCli({
        command: [
          "-n", String(from), "EVAL",
          "for _, k in ipairs(redis.call('KEYS', '*')) do redis.call('COPY', k, k, 'DB', ARGV[1]) end",
          "0", String(to),
        ],
      });
    };

    let scripts = 0;
    return {
      runId,
      redisPort,
      sql,
      redis: redisCli,
      runScript: ({ image, script, workdir, env }) => {
        scripts += 1;
        const name = `${runId}-script-${scripts}`;
        return run({
          name,
          args: [
            "run", "--rm", "--name", name,
            "--add-host", "host.docker.internal:host-gateway",
            ...Object.entries(env).flatMap(([key, value]) => ["-e", `${key}=${value}`]),
            "-w", workdir, "--entrypoint", "bun", image, "-e", script,
          ],
        }).finally(() => containers.delete(name));
      },
      snapshot: async ({ name }) => {
        await admin({ text: `CREATE DATABASE "snapshot_${name}" TEMPLATE checkstack` });
        for (const [live, kept] of REDIS_DATABASES) await copyRedis({ from: live, to: kept });
      },
      restore: async ({ name }) => {
        await admin({ text: "DROP DATABASE IF EXISTS checkstack WITH (FORCE)" });
        await admin({ text: `CREATE DATABASE checkstack TEMPLATE "snapshot_${name}"` });
        for (const [live, kept] of REDIS_DATABASES) await copyRedis({ from: kept, to: live });
      },
      empty: async () => {
        await admin({ text: "DROP DATABASE IF EXISTS checkstack WITH (FORCE)" });
        await admin({ text: "CREATE DATABASE checkstack" });
        for (const [live] of REDIS_DATABASES) await redisCli({ command: ["-n", String(live), "FLUSHDB"] });
      },
      commit: async ({ pod, label }) => {
        const image = `checkstack-upgrade-test:${runId}-${label}`;
        committed.add(image);
        await docker({ args: ["commit", pod.name, image] });
        return image;
      },
      startPod: async ({ image, label, env = {}, port, browser = false }) => {
        const name = `${runId}-${label}`;
        const hostPort = port ?? (await freePort());
        const variables: Record<string, string> = {
          DATABASE_URL: `postgresql://checkstack:checkstack@host.docker.internal:${pgPort}/checkstack`,
          BASE_URL: `http://localhost:${hostPort}`,
          ENCRYPTION_MASTER_KEY: ENCRYPTION_KEY,
          BETTER_AUTH_SECRET: AUTH_SECRET,
          INTERNAL_URL: "http://localhost:3000",
          ...env,
        };
        await run({
          name,
          args: [
            "run", "-d", "--name", name,
            "--add-host", "host.docker.internal:host-gateway",
            "--add-host", `${UPSTREAM_HOST}:${hostIp}`,
            "--security-opt", `seccomp=${SECCOMP}`,
            "--security-opt", "systempaths=unconfined",
            "--security-opt", "apparmor=unconfined",
            ...(browser ? ["--device", "/dev/net/tun"] : []),
            "-p", `${BIND}:${hostPort}:3000`,
            ...Object.entries(variables).flatMap(([key, value]) => ["-e", `${key}=${value}`]),
            image,
          ],
        });
        return runningPod({ name, baseUrl: `http://localhost:${hostPort}` });
      },
      startSatellite: async ({ image, label, coreUrl, clientId, token, env = {}, ports = [] }) => {
        const name = `${runId}-${label}`;
        const variables: Record<string, string> = {
          CHECKSTACK_CORE_URL: coreUrl.replace("localhost", "host.docker.internal"),
          CHECKSTACK_SATELLITE_CLIENT_ID: clientId,
          CHECKSTACK_SATELLITE_TOKEN: token,
          ...env,
        };
        await run({
          name,
          args: [
            "run", "-d", "--name", name,
            "--add-host", "host.docker.internal:host-gateway",
            "--add-host", `${UPSTREAM_HOST}:${hostIp}`,
            "--security-opt", `seccomp=${SECCOMP}`,
            "--security-opt", "systempaths=unconfined",
            "--security-opt", "apparmor=unconfined",
            ...ports.flatMap((mapping) => ["-p", mapping]),
            ...Object.entries(variables).flatMap(([key, value]) => ["-e", `${key}=${value}`]),
            image,
          ],
        });
        return runningPod({ name, baseUrl: "" });
      },
      removePods: async ({ keep }) => {
        for (const pod of pods.values()) await keep(pod);
        const names = [...containers].filter((name) => name !== pg && name !== redis);
        if (names.length > 0) await docker({ args: ["rm", "-fv", ...names], allowFailure: true });
        for (const name of names) containers.delete(name);
        pods.clear();
      },
      close,
    };
  } catch (error) {
    await close();
    throw error;
  }
}
