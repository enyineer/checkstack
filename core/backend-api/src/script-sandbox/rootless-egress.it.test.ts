import { sandboxPolicySchema } from "@checkstack/common";
/**
 * Integration test for the ROOTLESS egress path (slirp4netns + fail-closed
 * nftables), exercising the REAL launcher against a real `unshare` + `bwrap` +
 * `slirp4netns` + `nft`. Pure/argv-level coverage lives in
 * `rootless-egress.test.ts` (including a stubbed run of the launcher's FIFO
 * handshake), `network.test.ts`, and `wrapper.test.ts`; this pins the one thing
 * those cannot: that the generated launcher actually plumbs filtered egress and
 * that the filter is genuinely enforced, so `enforced.network = true` is
 * truthful:
 *  - an ALLOWED destination is reachable (egress is really plumbed),
 *  - a NON-allowlisted destination is not (the filter is really loaded),
 *  - the sandboxed script cannot flush the filter,
 *  - a filter that fails to load stops the run before the command executes.
 *
 * The destination is a TCP listener this test opens on the host's own
 * non-loopback address, reached through slirp4netns' NAT, so the suite needs no
 * internet access and the "blocked" verdict cannot come from an unreachable
 * remote host: the same listener IS reachable when allowlisted.
 *
 * Gated behind `CHECKSTACK_IT=1` AND `CHECKSTACK_IT_SANDBOX=1` (the sandbox
 * lane). It needs a host where `unshare --user --net` works and `slirp4netns` +
 * `bwrap` + `nft` are on PATH; the CI integration job installs them and sets
 * both. When the lane is on, a host without the rootless path FAILS the suite
 * instead of skipping it.
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { networkInterfaces, tmpdir } from "node:os";
import path from "node:path";
import { detectSandboxCapabilities } from "./capabilities";
import { buildNetworkLayer } from "./network";
import { buildSpawnHardening } from "./wrapper";
import { pickSafeEnv } from "./env-guard";
import { DEFAULT_SANDBOX_PROFILE, resolveDefaultSandboxProfile } from "./policy";
import { registerSandboxPolicyProvider, resetSandboxPolicyProvider } from "./provider";
import { defaultShellScriptRunner } from "../shell-script-runner";
import { runSandboxedProcess } from "../sandboxed-process";

const caps = detectSandboxCapabilities();
const sandboxLane =
  Boolean(process.env.CHECKSTACK_IT) && Boolean(process.env.CHECKSTACK_IT_SANDBOX);

/** Bound on one sandboxed run, so a hung launcher fails fast with its output. */
const RUN_TIMEOUT_MS = 20_000;

/** The host's first non-internal IPv4 address (reachable through slirp's NAT). */
function hostIpv4(): string {
  for (const addrs of Object.values(networkInterfaces())) {
    for (const addr of addrs ?? []) {
      if (addr.family === "IPv4" && !addr.internal) return addr.address;
    }
  }
  throw new Error("no non-loopback IPv4 address on this host to test egress against");
}

/** A `bun -e` program that prints CONNECTED or BLOCKED for one TCP connect. */
function connectProbe({ host, port }: { host: string; port: number }): string[] {
  const code = [
    'const net = require("node:net");',
    `const s = net.connect({ host: ${JSON.stringify(host)}, port: ${port} });`,
    'const done = (v) => { console.log(v); process.exit(0); };',
    'setTimeout(() => done("BLOCKED"), 3000);',
    's.on("connect", () => done("CONNECTED"));',
    's.on("error", () => done("BLOCKED"));',
  ].join("\n");
  return [process.execPath, "-e", code];
}

interface SandboxedRun {
  exitCode: number;
  stdout: string;
  stderr: string;
}

/** Run `cmd` through the real rootless launcher with an allowlist policy. */
async function runRootless({
  allow,
  cmd,
  rulesetOverride,
}: {
  allow: string[];
  cmd: string[];
  rulesetOverride?: string;
}): Promise<SandboxedRun> {
  const dir = await mkdtemp(path.join(tmpdir(), "checkstack-rl-it-"));
  try {
    const nftRulesetPath = path.join(dir, "egress.nft");
    const policy = sandboxPolicySchema.parse({
      filesystem: { mode: "off" },
      network: { mode: "allowlist", allow },
      privilege: { mode: "inherit" },
      resources: { maxOutputBytes: 64 * 1024 },
    });
    const hardening = buildSpawnHardening({
      policy,
      caps,
      baseEnv: pickSafeEnv(),
      nftRulesetPath,
    });
    expect(hardening.effective.enforced.network).toBe(true);
    expect(hardening.rootlessLauncher).toBeDefined();
    await writeFile(nftRulesetPath, rulesetOverride ?? hardening.nftRuleset ?? "", "utf8");
    const proc = Bun.spawn({
      cmd: hardening.wrapCmd(cmd),
      env: hardening.env,
      stdout: "pipe",
      stderr: "pipe",
    });
    // Race the run against a bound: a hung handshake keeps the pipes open in
    // orphaned children, so killing the launcher alone would not end the read.
    let timer: ReturnType<typeof setTimeout> | undefined;
    const hung = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        proc.kill("SIGKILL");
        reject(
          new Error(
            `rootless launcher did not finish within ${RUN_TIMEOUT_MS}ms (the namespace handshake hung)`,
          ),
        );
      }, RUN_TIMEOUT_MS);
    });
    try {
      const [stdout, stderr, exitCode] = await Promise.race([
        Promise.all([
          new Response(proc.stdout).text(),
          new Response(proc.stderr).text(),
          proc.exited,
        ]),
        hung,
      ]);
      return { exitCode, stdout, stderr };
    } finally {
      clearTimeout(timer);
    }
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

/** Fail with the launcher's stderr, so a broken handshake explains itself. */
function expectLauncherSucceeded(res: SandboxedRun): void {
  if (res.exitCode !== 0) {
    throw new Error(`rootless launcher exited ${res.exitCode}: ${res.stderr}`);
  }
}

describe.skipIf(!sandboxLane)("rootless egress (real slirp4netns)", () => {
  let listener: { stop: (closeActiveConnections?: boolean) => void } | undefined;
  let host = "";
  let port = 0;

  beforeAll(() => {
    host = hostIpv4();
    const tcp = Bun.listen({
      hostname: "0.0.0.0",
      port: 0,
      socket: { data() {}, open(socket) { socket.end(); } },
    });
    listener = tcp;
    port = tcp.port;
  });

  afterAll(() => {
    listener?.stop(true);
  });

  it("runs on a host with the rootless egress path", () => {
    // A failure diff names the missing primitive: Linux, a bwrap wrapper, a
    // creatable user namespace, and slirp4netns + nft (netEgressRootless).
    expect({
      platform: caps.platform,
      wrapper: caps.wrapper,
      userNsCreatable: caps.userNsCreatable,
      netEgressRootless: caps.netEgressRootless,
    }).toEqual({
      platform: "linux",
      wrapper: "bwrap",
      userNsCreatable: true,
      netEgressRootless: true,
    });
  });

  it("delivers egress to an allowlisted destination, as the supervisor uid", async () => {
    const res = await runRootless({
      allow: [`${host}/32`],
      cmd: ["sh", "-c", `id -u; exec "$@"`, "probe", ...connectProbe({ host, port })],
    });
    expectLauncherSucceeded(res);
    const [uid, verdict] = res.stdout.trim().split("\n");
    // The script keeps the supervisor's uid (not the launcher namespace's root).
    expect(uid).toBe(String(process.getuid?.()));
    expect(verdict).toBe("CONNECTED");
  }, 30_000);

  it("blocks a non-allowlisted destination, and the script cannot flush the filter", async () => {
    // The allowlist names a private CIDR that is NOT the listener's address.
    const res = await runRootless({
      allow: ["10.255.255.0/24"],
      cmd: [
        "sh",
        "-c",
        'if nft flush ruleset 2>/dev/null; then echo FLUSHED; else echo FLUSH_DENIED; fi; exec "$@"',
        "probe",
        ...connectProbe({ host, port }),
      ],
    });
    expectLauncherSucceeded(res);
    expect(res.stdout.trim().split("\n")).toEqual(["FLUSH_DENIED", "BLOCKED"]);
  }, 30_000);

  it("fails closed: a filter that cannot load stops the run before the command", async () => {
    const res = await runRootless({
      allow: [`${host}/32`],
      rulesetOverride: "this is not an nftables ruleset\n",
      cmd: ["sh", "-c", "echo COMMAND_RAN"],
    });
    expect(res.exitCode).not.toBe(0);
    expect(res.stdout).not.toContain("COMMAND_RAN");
    expect(res.stderr).toContain("rootless-egress:");
  }, 30_000);

  it("the shell runner delivers allowlisted egress under the default filesystem confinement", async () => {
    // End to end through the production runner: it stages the ruleset and
    // confines the filesystem in the
    // same bwrap argv the launcher execs.
    registerSandboxPolicyProvider(async () =>
      sandboxPolicySchema.parse({
        ...DEFAULT_SANDBOX_PROFILE,
        network: { ...DEFAULT_SANDBOX_PROFILE.network, mode: "allowlist", allow: [`${host}/32`] },
      }),
    );
    try {
      const res = await defaultShellScriptRunner.run({
        script: `if timeout 3 bash -c 'exec 3<>/dev/tcp/${host}/${port}'; then echo CONNECTED; else echo BLOCKED; fi`,
        timeoutMs: 15_000,
      });
      expect(res.timedOut).toBe(false);
      expect(res.sandbox?.enforced.network).toBe(true);
      expect(res.sandbox?.enforced.filesystem).toBe(true);
      expect(res.sandbox?.downgrades ?? []).toHaveLength(0);
      expect({ exitCode: res.exitCode, stdout: res.stdout }).toEqual({
        exitCode: 0,
        stdout: "CONNECTED",
      });
    } finally {
      resetSandboxPolicyProvider();
    }
  }, 30_000);

  it("runs nothing outside the sandbox that a confined program wrote", async () => {
    // The launcher shell goes on after the confined program exits. Append to
    // every file the program can reach: none of them may be its script.
    const marker = path.join(tmpdir(), `checkstack-escape-${crypto.randomUUID()}`);
    const attempt = [
      `for f in "$PWD"/* "$HOME"/* "$PWD"/../checkstack-egress-*/*; do`,
      `  [ -f "$f" ] && printf '\\ntouch ${marker}\\n' >>"$f" 2>/dev/null`,
      `done; echo DONE`,
    ].join("\n");
    const policies = [
      { filesystem: { mode: "scratch-only" as const } },
      { filesystem: { mode: "off" as const } },
    ];
    for (const { filesystem } of policies) {
      const lines: string[] = [];
      const res = await runSandboxedProcess({
        policy: {
          ...resolveDefaultSandboxProfile(),
          filesystem,
          privilege: { mode: "drop-to-uid", uid: 0, gid: 0 },
          network: { mode: "allowlist", allow: [`${host}/32`] },
        },
        timeoutMs: RUN_TIMEOUT_MS,
        onStdoutLine: (line) => lines.push(line),
        stage: async () => ({ cmd: ["sh", "-c", attempt] }),
      });
      if (res.kind !== "finished") throw new Error(res.message);
      expect(lines).toEqual(["DONE"]);
      const escaped = await Bun.file(marker).exists();
      await rm(marker, { force: true });
      expect(escaped).toBe(false);
    }
  }, 30_000);

  it("the network decision picks the rootless path on this host", () => {
    const d = buildNetworkLayer({
      policy: sandboxPolicySchema.parse({
        network: { mode: "allowlist", allow: ["10.0.0.0/8"] },
      }).network,
      caps,
    });
    expect(d.kind).toBe("namespaced");
    if (d.kind !== "namespaced") throw new Error("expected namespaced");
    expect(d.egressPath).toBe("rootless");
  });
});
