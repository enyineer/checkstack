/**
 * REAL satellite-browser IMAGE end-to-end test.
 *
 * Proves the `checkstack-satellite-browser` image actually runs a browser check:
 * a real core backend (host process) with a satellite and a browser check
 * assigned to it, and the satellite running AS THE IMAGE in Docker (the way an
 * operator runs it, with the tuned seccomp profile, the /proc unmask and
 * /dev/net/tun). The satellite loads the browser strategy, reports it ready,
 * receives the assignment, opens a page served by this test in Chromium inside
 * the sandbox, and the run lands in core's `health_check_runs`.
 *
 * Gated: skipped unless CHECKSTACK_BROWSER_IMAGE_E2E is set to the image to
 * test (e.g. `checkstack-satellite-browser:local`). Excluded from `bun run test`
 * (core/e2e and `*.it.test.*`). Run it explicitly:
 *
 *   docker build -f Dockerfile.satellite.browser -t checkstack-satellite-browser:local .
 *   CHECKSTACK_BROWSER_IMAGE_E2E=checkstack-satellite-browser:local \
 *     bun --env-file=.env test core/e2e/satellite-browser-image.e2e.it.test.ts
 *
 * Needs Docker, the dev Postgres (`DATABASE_URL`; an isolated database is
 * dropped and recreated) and the frontend is NOT needed. `host.docker.internal`
 * is how the container reaches this host (Docker Desktop, or Linux with the
 * `host-gateway` mapping this test adds).
 */

import { describe, it, expect } from "bun:test";
import { SQL } from "bun";
import net from "node:net";
import path from "node:path";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { z } from "zod";
import { startTestApp } from "../../plugins/healthcheck-browser-backend/src/testing/test-app";

const IMAGE = process.env.CHECKSTACK_BROWSER_IMAGE_E2E;
const REPO_ROOT = path.resolve(import.meta.dir, "..", "..");
const E2E_DB_NAME = "checkstack_browser_image_e2e";
const BACKEND_READY_TIMEOUT_MS = 120_000;
const RUN_TIMEOUT_MS = 180_000;
const TEST_TIMEOUT_MS = 420_000;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Grab an ephemeral free TCP port by binding :0 and reading the assignment. */
function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (address && typeof address === "object") {
        const { port } = address;
        server.close(() => resolve(port));
      } else {
        server.close(() =>
          reject(new Error("could not determine a free port")),
        );
      }
    });
  });
}

/**
 * Wraps a spawned child, streaming its stdout+stderr into one growing log
 * buffer (echoed with a label for the run output) and letting callers await a
 * marker line via `waitFor`.
 */
class ChildProcess {
  private log = "";
  private readonly waiters: Array<{ re: RegExp; resolve: () => void }> = [];
  readonly proc: Bun.Subprocess<"ignore", "pipe", "pipe">;

  constructor(
    private readonly label: string,
    proc: Bun.Subprocess<"ignore", "pipe", "pipe">,
  ) {
    this.proc = proc;
    void this.pump(proc.stdout);
    void this.pump(proc.stderr);
  }

  private async pump(stream: ReadableStream<Uint8Array>): Promise<void> {
    const reader = stream.getReader();
    const decoder = new TextDecoder();
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        const text = decoder.decode(value, { stream: true });
        this.log += text;
        for (const line of text.split("\n")) {
          if (line.trim().length > 0) console.log(`[${this.label}] ${line}`);
        }
        for (let i = this.waiters.length - 1; i >= 0; i -= 1) {
          const waiter = this.waiters[i];
          if (waiter.re.test(this.log)) {
            this.waiters.splice(i, 1);
            waiter.resolve();
          }
        }
      }
    } catch {
      // Stream closed (process killed on teardown); nothing to do.
    }
  }

  waitFor(re: RegExp, timeoutMs: number): Promise<void> {
    if (re.test(this.log)) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        const index = this.waiters.findIndex((w) => w.resolve === wrapped);
        if (index >= 0) this.waiters.splice(index, 1);
        reject(
          new Error(
            `${this.label}: timed out after ${timeoutMs}ms waiting for ${re}\n` +
              `--- ${this.label} log tail ---\n${this.log.slice(-2000)}`,
          ),
        );
      }, timeoutMs);
      const wrapped = (): void => {
        clearTimeout(timer);
        resolve();
      };
      this.waiters.push({ re, resolve: wrapped });
    });
  }

  async kill(): Promise<void> {
    this.proc.kill();
    try {
      await this.proc.exited;
    } catch {
      // Already gone.
    }
  }
}

/** Poll an HTTP URL until it answers 200, or throw once the deadline passes. */
async function waitForHttp200(url: string, timeoutMs: number): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  let last = "no attempt";
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.status === 200) return;
      last = `status ${res.status}`;
    } catch (error) {
      last = String(error);
    }
    await sleep(500);
  }
  throw new Error(
    `${url} did not become ready within ${timeoutMs}ms (last: ${last})`,
  );
}


async function docker({ args }: { args: string[] }): Promise<{ code: number; out: string; stdout: string }> {
  const proc = Bun.spawn({ cmd: ["docker", ...args], stdout: "pipe", stderr: "pipe" });
  const [stdout, stderr] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
  ]);
  const code = await proc.exited;
  return { code, out: stdout + stderr, stdout };
}

describe.skipIf(!IMAGE)("satellite-browser image runs a browser check (real core + image)", () => {
  it(
    "reports the browser ready and a goto + check flow passes on the satellite",
    async () => {
      const databaseUrl = process.env.DATABASE_URL;
      if (!databaseUrl) throw new Error("DATABASE_URL is not set - run with `bun --env-file=.env test ...`");
      const e2eUrl = new URL(databaseUrl);
      e2eUrl.pathname = `/${E2E_DB_NAME}`;
      const adminUrl = new URL(databaseUrl);
      adminUrl.pathname = "/postgres";

      const scratch = mkdtempSync(path.join(tmpdir(), "browser-image-e2e-"));
      const containerName = `checkstack-browser-image-e2e-${crypto.randomUUID().slice(0, 8)}`;
      const app = startTestApp({ hostname: "0.0.0.0" });
      let backend: ChildProcess | undefined;
      let seedSql: SQL | undefined;

      const admin = new SQL(adminUrl.toString(), { max: 1 });
      try {
        await admin.unsafe(`DROP DATABASE IF EXISTS "${E2E_DB_NAME}" WITH (FORCE)`);
        await admin.unsafe(`CREATE DATABASE "${E2E_DB_NAME}"`);
      } finally {
        await admin.end();
      }

      try {
        // The address the container reaches this host on (a literal IP: the
        // browser's sandboxed network has no /etc/hosts of the container).
        const resolved = await docker({
          args: ["run", "--rm", "--add-host", "host.docker.internal:host-gateway", "alpine", "getent", "ahostsv4", "host.docker.internal"],
        });
        const hostIp = resolved.out.trim().split(/\s+/)[0];
        if (!hostIp) throw new Error(`cannot resolve the host address: ${resolved.out}`);

        const corePort = await getFreePort();
        const coreBaseUrl = `http://127.0.0.1:${corePort}`;
        backend = new ChildProcess(
          "core",
          Bun.spawn({
            cmd: ["bun", path.join("core", "backend", "src", "index.ts")],
            cwd: REPO_ROOT,
            stdout: "pipe",
            stderr: "pipe",
            env: {
              ...process.env,
              DATABASE_URL: e2eUrl.toString(),
              PORT: String(corePort),
              BASE_URL: coreBaseUrl,
              INTERNAL_URL: coreBaseUrl,
              CHECKSTACK_FRONTEND_DIST: path.join(REPO_ROOT, "core", "frontend", "dist"),
              CHECKSTACK_USAGE_REPORTING: "off",
              // A throwaway instance: keys are generated unless the .env has them.
              ENCRYPTION_MASTER_KEY:
                process.env.ENCRYPTION_MASTER_KEY ?? Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("hex"),
              BETTER_AUTH_SECRET:
                process.env.BETTER_AUTH_SECRET ?? Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("hex"),
            },
          }),
        );
        await waitForHttp200(`${coreBaseUrl}/.checkstack/ready`, BACKEND_READY_TIMEOUT_MS);

        // --- Seed: satellite, system, a browser check assigned to it -------
        seedSql = new SQL(e2eUrl.toString(), { max: 2 });
        const token = `csat_${Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64url")}`;
        const tokenHash = await Bun.password.hash(token, { algorithm: "bcrypt", cost: 10 });
        const [satellite] = z.array(z.object({ id: z.string() })).parse(
          await seedSql`
            INSERT INTO plugin_satellite.satellites (name, region, tags, token_hash)
            VALUES (${"browser-image-e2e"}, ${"e2e"}, ${"{}"}::jsonb, ${tokenHash})
            RETURNING id`,
        );
        if (!satellite) throw new Error("satellite not seeded");
        const systemId = crypto.randomUUID();
        await seedSql`INSERT INTO plugin_catalog.systems (id, name) VALUES (${systemId}, ${"Browser image e2e"})`;
        const pageUrl = `http://${hostIp}:${app.port}/login`;
        const [configuration] = z.array(z.object({ id: z.string() })).parse(
          await seedSql`
            INSERT INTO plugin_healthcheck.health_check_configurations
              (name, strategy_id, config, collectors, interval_seconds)
            VALUES (
              ${"Browser image e2e"}, ${"healthcheck-browser.browser"},
              ${JSON.stringify({ timeout: 90_000, retryOnFailure: false, screenshots: "off" })}::text::jsonb,
              ${JSON.stringify([
                {
                  id: crypto.randomUUID(),
                  collectorId: "healthcheck-browser.flow",
                  config: {
                    steps: [
                      { id: "open", type: "goto", url: pageUrl },
                      { id: "form", type: "check", target: { role: "button", name: "Sign in", exact: true }, matcher: "toBeVisible" },
                    ],
                  },
                },
              ])}::text::jsonb,
              ${60}
            ) RETURNING id`,
        );
        if (!configuration) throw new Error("configuration not seeded");
        // Only on the satellite, so the run below can only be its own. `::text`
        // stores JSON as such; Bun's client would otherwise store a JSON string.
        await seedSql`
          INSERT INTO plugin_healthcheck.system_health_checks (system_id, configuration_id, enabled, include_local, satellite_ids)
          VALUES (${systemId}, ${configuration.id}::uuid, ${true}, ${false}, ${JSON.stringify([satellite.id])}::text::jsonb)`;

        // --- Run the IMAGE the way an operator would ------------------------
        const seccomp = await docker({ args: ["run", "--rm", IMAGE!, "print-seccomp"] });
        if (seccomp.code !== 0) throw new Error(`print-seccomp failed: ${seccomp.out}`);
        const seccompPath = path.join(scratch, "checkstack-userns.json");
        writeFileSync(seccompPath, seccomp.stdout);
        const started = await docker({
          args: [
            "run", "-d", "--name", containerName,
            "--add-host", "host.docker.internal:host-gateway",
            "--security-opt", `seccomp=${seccompPath}`,
            "--security-opt", "systempaths=unconfined",
            // On an AppArmor host (Ubuntu, Debian) Docker's default profile denies
            // the mounts bwrap makes. Other hosts ignore this.
            "--security-opt", "apparmor=unconfined",
            "--device", "/dev/net/tun",
            "-e", `CHECKSTACK_CORE_URL=http://host.docker.internal:${corePort}`,
            "-e", `CHECKSTACK_SATELLITE_CLIENT_ID=${satellite.id}`,
            "-e", `CHECKSTACK_SATELLITE_TOKEN=${token}`,
            IMAGE!,
          ],
        });
        if (started.code !== 0) throw new Error(`docker run failed: ${started.out}`);

        // 1. The satellite reported its browser strategy READY (and no capability).
        const deadline = Date.now() + RUN_TIMEOUT_MS;
        let readiness: unknown;
        while (Date.now() < deadline) {
          const rows = await seedSql`SELECT strategy_readiness, capabilities FROM plugin_satellite.satellites WHERE id = ${satellite.id}::uuid`;
          const row = rows[0] as { strategy_readiness: Record<string, { ready: boolean }>; capabilities: string[] } | undefined;
          if (row && Object.keys(row.strategy_readiness).length > 0) {
            readiness = row.strategy_readiness;
            expect(row.capabilities).toEqual([]);
            break;
          }
          await sleep(1000);
        }
        if (readiness === undefined) {
          const logs = await docker({ args: ["logs", "--tail", "80", containerName] });
          throw new Error(`the satellite never reported its readiness. Satellite log tail:\n${logs.out}`);
        }
        expect(readiness).toMatchObject({ "healthcheck-browser.browser": { ready: true } });

        // 2. The browser flow ran on the satellite and PASSED.
        let run: { status: string; result: Record<string, unknown> | null; source_id: string | null } | undefined;
        while (Date.now() < deadline) {
          const rows = await seedSql`
            SELECT status, result, source_id FROM plugin_healthcheck.health_check_runs
            WHERE configuration_id = ${configuration.id}::uuid ORDER BY "timestamp" DESC LIMIT 1`;
          run = rows[0] as typeof run;
          if (run) break;
          await sleep(1500);
        }
        if (!run) {
          const logs = await docker({ args: ["logs", "--tail", "80", containerName] });
          throw new Error(`no browser run reached core. Satellite log tail:\n${logs.out}`);
        }
        expect(run.source_id).toBe(satellite.id);
        if (run.status !== "healthy") {
          const logs = await docker({ args: ["logs", "--tail", "80", containerName] });
          throw new Error(`browser run was ${run.status}: ${JSON.stringify(run.result)}\nSatellite log tail:\n${logs.out}`);
        }
      } finally {
        await docker({ args: ["rm", "-fv", containerName] });
        app.stop();
        await backend?.kill();
        await seedSql?.end();
        rmSync(scratch, { recursive: true, force: true });
        const drop = new SQL(adminUrl.toString(), { max: 1 });
        try {
          await drop.unsafe(`DROP DATABASE IF EXISTS "${E2E_DB_NAME}" WITH (FORCE)`);
        } finally {
          await drop.end();
        }
      }
    },
    TEST_TIMEOUT_MS,
  );
});
