import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  buildRootlessInnerScript,
  buildRootlessLauncherScript,
  SLIRP4NETNS_CHILD_IP,
  SLIRP4NETNS_GATEWAY,
  SLIRP4NETNS_TAP_DEVICE,
  launcherRefusal,
} from "./rootless-egress";

/** The inner shell's "namespace ready" signal: its own PID on fd 9. */
const READY_SIGNAL = `printf '%s\\n' "$$" >&9`;

describe("buildRootlessInnerScript — fail-closed filter ordering", () => {
  const inner = buildRootlessInnerScript({ nftRulesetPath: "/run/egress.nft" });

  it("loads the nft filter BEFORE signaling readiness or exec'ing", () => {
    const nftIdx = inner.indexOf("nft -f");
    const readyIdx = inner.indexOf(READY_SIGNAL);
    const execIdx = inner.indexOf('exec "$@"');
    // Filter loads first, THEN we announce the namespace, THEN exec the command.
    expect(nftIdx).toBeGreaterThanOrEqual(0);
    expect(nftIdx).toBeLessThan(readyIdx);
    expect(readyIdx).toBeLessThan(execIdx);
  });

  it("is `set -e` so a failed nft load aborts before exec (never unfiltered)", () => {
    expect(inner.startsWith("set -e")).toBe(true);
  });

  it("waits for the launcher's network-ready signal before exec", () => {
    const readyIdx = inner.indexOf(READY_SIGNAL);
    const waitIdx = inner.indexOf("IFS= read -r _ <&8");
    const execIdx = inner.indexOf('exec "$@"');
    expect(readyIdx).toBeLessThan(waitIdx);
    expect(waitIdx).toBeLessThan(execIdx);
  });

  it("closes both handshake fds before exec, so the command inherits neither", () => {
    const execIdx = inner.indexOf('exec "$@"');
    expect(inner.indexOf("exec 9>&-")).toBeLessThan(execIdx);
    expect(inner.indexOf("exec 8<&-")).toBeLessThan(execIdx);
  });

  it("execs the real command via positional args (no string splicing)", () => {
    expect(inner).toContain('exec "$@"');
  });
});

describe("buildRootlessLauncherScript — slirp4netns orchestration", () => {
  const launcher = buildRootlessLauncherScript({
    bwrapArgv: ["bwrap", "--unshare-all", "--share-net", "--die-with-parent"],
    nftRulesetPath: "/run/egress.nft",
  });

  it("creates the user+net namespace itself so the filter loads as its root", () => {
    expect(launcher).toContain("unshare --user --map-root-user --net --");
  });

  it("threads bwrap and the real command through the inner sh as positional args", () => {
    // `sh -c <inner> checkstack-rootless-egress <bwrap...> -- "$@"` forwards
    // the launcher's own "$@" (the real command) verbatim behind the bwrap argv.
    expect(launcher).toContain("checkstack-rootless-egress");
    expect(launcher).toContain(' -- "$@"');
  });

  it("maps the sandbox back to the supervisor uid/gid when no drop is set", () => {
    expect(launcher).toContain('--gid "$host_gid" --uid "$host_uid"');
  });

  it("keeps a privilege-layer --uid/--gid drop instead of adding its own", () => {
    const withDrop = buildRootlessLauncherScript({
      bwrapArgv: ["bwrap", "--unshare-all", "--share-net", "--gid", "65532", "--uid", "65532"],
      nftRulesetPath: "/run/egress.nft",
    });
    expect(withDrop).not.toContain('--uid "$host_uid"');
    expect(withDrop).not.toContain('--gid "$host_gid"');
    expect(withDrop).toContain("'--uid' '65532'");
  });

  it("holds net_ready open read-write so the inner read-open cannot deadlock", () => {
    // Regression: without a writer attached, the inner `8<"$net_ready"` open
    // blocked forever while the launcher waited on ns_ready.
    const holdIdx = launcher.indexOf('exec 6<>"$net_ready"');
    const spawnIdx = launcher.indexOf("unshare --user");
    expect(holdIdx).toBeGreaterThanOrEqual(0);
    expect(holdIdx).toBeLessThan(spawnIdx);
    expect(launcher).toContain('6>&- 9>"$ns_ready" 8<"$net_ready" &');
  });

  it("configures slirp4netns with the deterministic tap device + ready-fd", () => {
    expect(launcher).toContain("slirp4netns --configure");
    expect(launcher).toContain("--ready-fd=3");
    expect(launcher).toContain(SLIRP4NETNS_TAP_DEVICE);
  });

  it("signals the child only AFTER slirp4netns readies tap0 (no unfiltered window)", () => {
    const slirpReadIdx = launcher.indexOf('head -c 1 <"$slirp_ready"');
    const netReadyIdx = launcher.indexOf("printf 'ready\\n' >&6");
    expect(slirpReadIdx).toBeGreaterThanOrEqual(0);
    expect(netReadyIdx).toBeGreaterThanOrEqual(0);
    // The launcher waits for slirp4netns readiness, THEN releases the child.
    expect(slirpReadIdx).toBeLessThan(netReadyIdx);
  });

  it("fails closed (non-zero exit) when the namespace or filter cannot be set up", () => {
    expect(launcher).toContain("fail_closed 70");
  });

  it("fails closed (non-zero exit) when slirp4netns never readies", () => {
    expect(launcher).toContain("fail_closed 71");
  });

  it("a refusal is told apart from a script that ends with the same code", () => {
    // The texts come from the launcher itself, so the two cannot drift apart.
    const refusals = [...launcher.matchAll(/fail_closed (7\d) "([^"]+)"/g)];
    expect(refusals).toHaveLength(2);
    for (const [, code, text] of refusals) {
      expect(launcherRefusal({ exitCode: Number(code), stderr: `slirp: no\nrootless-egress: ${text}\n` })).toBe(text);
    }
    expect(launcherRefusal({ exitCode: 70, stderr: "software error" })).toBeUndefined();
    expect(launcherRefusal({ exitCode: 1, stderr: `rootless-egress: ${refusals[0]?.[2]}` })).toBeUndefined();
  });

  it("propagates the child's exit code", () => {
    expect(launcher).toContain('wait "$ns_pid"');
    expect(launcher).toContain("exit $?");
  });

  it("tears down slirp4netns + temp FIFOs on every exit path", () => {
    expect(launcher).toContain("trap cleanup EXIT INT TERM");
    expect(launcher).toContain('kill "$slirp_pid"');
    expect(launcher).toContain('rm -rf "$work"');
  });

  it("embeds the provided bwrap argv verbatim (quoted)", () => {
    expect(launcher).toContain("'bwrap' '--unshare-all' '--share-net'");
  });

  it("documents the deterministic addressing constants", () => {
    // Sanity: the deterministic slirp4netns plan is stable (no operator input).
    expect(SLIRP4NETNS_CHILD_IP).toBe("10.0.2.100");
    expect(SLIRP4NETNS_GATEWAY).toBe("10.0.2.2");
  });
});

/**
 * Run the REAL generated launcher with stub `unshare` / `nft` / `slirp4netns` /
 * `bwrap` on PATH. The stubs exec through (no namespaces), so this proves the
 * launcher's FIFO handshake and fail-closed exits on any POSIX host, without the
 * sandbox lane. It is the guard for the deadlock the string checks above
 * cannot see: the old launcher hung here forever.
 */
describe("buildRootlessLauncherScript — handshake (stubbed primitives)", () => {
  let dir = "";
  let stubDir = "";
  let launcher = "";
  let bwrapArgsPath = "";

  /** Skip the flags up to `--`, then exec the rest (unshare / bwrap stubs). */
  const passThrough = (record: string): string =>
    `#!/bin/sh\n${record}while [ "$#" -gt 0 ] && [ "$1" != "--" ]; do shift; done\nshift\nexec "$@"\n`;

  beforeAll(async () => {
    dir = await mkdtemp(path.join(tmpdir(), "checkstack-rl-stub-"));
    stubDir = path.join(dir, "bin");
    bwrapArgsPath = path.join(dir, "bwrap-args");
    await mkdir(stubDir, { recursive: true });
    const stubs: Record<string, string> = {
      unshare: passThrough(""),
      bwrap: passThrough(`printf '%s\\n' "$*" > ${JSON.stringify(bwrapArgsPath)}\n`),
      nft: '#!/bin/sh\nexit "${STUB_NFT_EXIT:-0}"\n',
      // Like slirp4netns: write one byte (no newline) to the ready fd, close it,
      // keep running until the launcher kills it.
      "slirp4netns":
        '#!/bin/sh\nif [ -n "${STUB_SLIRP_FAIL:-}" ]; then exit 1; fi\nprintf 1 >&3\nexec 3>&-\nexec sleep 30\n',
    };
    for (const [name, body] of Object.entries(stubs)) {
      await writeFile(path.join(stubDir, name), body, { mode: 0o755 });
    }
    launcher = buildRootlessLauncherScript({
      bwrapArgv: ["bwrap", "--unshare-all", "--share-net", "--die-with-parent"],
      nftRulesetPath: path.join(dir, "egress.nft"),
      resolvConf: {
        destination: "/etc/resolv.conf",
        content: "nameserver 10.0.2.3\n",
      },
    });
  });

  afterAll(async () => {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  });

  async function runLauncher({
    cmd,
    env = {},
  }: {
    cmd: string[];
    env?: Record<string, string>;
  }): Promise<{ exitCode: number; stdout: string; stderr: string }> {
    const proc = Bun.spawn({
      cmd: ["sh", "-c", launcher, "launcher", ...cmd],
      env: { ...process.env, PATH: `${stubDir}:${process.env.PATH ?? ""}`, ...env },
      stdout: "pipe",
      stderr: "pipe",
    });
    let timer: ReturnType<typeof setTimeout> | undefined;
    const hung = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        proc.kill("SIGKILL");
        reject(new Error("launcher handshake hung"));
      }, 5000);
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
  }

  it("completes the handshake and runs the command through bwrap", async () => {
    const res = await runLauncher({ cmd: ["sh", "-c", "echo RAN"] });
    expect(res.exitCode).toBe(0);
    expect(res.stdout.trim()).toBe("RAN");
    // bwrap ran with the supervisor's ids appended before the `--`.
    const bwrapArgs = await readFile(bwrapArgsPath, "utf8");
    expect(bwrapArgs).toContain(`--uid ${process.getuid?.()}`);
    expect(bwrapArgs).toContain(`--gid ${process.getgid?.()}`);
    expect(bwrapArgs).toContain("-- sh -c echo RAN");
    // The resolver file is written before bwrap binds it.
    expect(bwrapArgs).toMatch(/--ro-bind \S+\/slirp\.\w+\/resolv\.conf \/etc\/resolv\.conf/);
  });

  it("propagates the command's exit code", async () => {
    const res = await runLauncher({ cmd: ["sh", "-c", "exit 7"] });
    expect(res.exitCode).toBe(7);
  });

  it("fails closed with 70 when the filter cannot load, never running the command", async () => {
    const res = await runLauncher({
      cmd: ["sh", "-c", "echo RAN"],
      env: { STUB_NFT_EXIT: "1" },
    });
    expect(res.exitCode).toBe(70);
    expect(res.stdout).not.toContain("RAN");
    expect(res.stderr).toContain("nft filter load failed");
  });

  it("fails closed with 71 when slirp4netns never readies, never running the command", async () => {
    const res = await runLauncher({
      cmd: ["sh", "-c", "echo RAN"],
      env: { STUB_SLIRP_FAIL: "1" },
    });
    expect(res.exitCode).toBe(71);
    expect(res.stdout).not.toContain("RAN");
    expect(res.stderr).toContain("slirp4netns failed");
  });
});
