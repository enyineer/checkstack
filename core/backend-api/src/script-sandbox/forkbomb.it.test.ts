import { sandboxPolicySchema, type SandboxPolicy } from "@checkstack/common";
/**
 * Integration test for PER-RUN FORK-BOMB CONTAINMENT (Item 1), exercising the
 * REAL shell + ESM runners against a real `bwrap` + `prlimit` on a host that can
 * create unprivileged user namespaces. Pure/argv-level coverage (that `--nproc`
 * is emitted inside the bwrap userns) lives in `wrapper.test.ts`; this pins the
 * one thing that cannot: that the cap + the per-run PID namespace genuinely
 * CONTAIN an aggressive fork bomb (it fails cleanly, capped) while the
 * supervisor process stays alive and able to fork.
 *
 * The mechanism: rootless `bwrap --unshare-all` creates a fresh USER namespace
 * (so the per-(uid, userns) RLIMIT_NPROC isolates THIS run's process count even
 * though the child shares the supervisor's uid 65532) AND a fresh PID namespace
 * (so a single kill of the wrapper reaps the whole fork tree). Verified
 * in-container: the bomb hits the cap and the supervisor keeps forking.
 *
 * Gated behind `CHECKSTACK_IT=1` AND `CHECKSTACK_IT_SANDBOX=1` (the sandbox
 * lane: a Linux host with `bwrap` + `prlimit` that can create unprivileged user
 * namespaces). The CI integration job installs those primitives and sets both.
 * When the lane is on, a host that lacks them FAILS the suite instead of
 * skipping it, so a broken CI host can never turn this guard into a no-op.
 */
import { describe, expect, it } from "bun:test";
import { detectSandboxCapabilities } from "./capabilities";
import { DEFAULT_SANDBOX_PROFILE } from "./policy";
import { registerSandboxPolicyProvider } from "./provider";
import { defaultShellScriptRunner } from "../shell-script-runner";
import { defaultEsmScriptRunner } from "../esm-script-runner";

const caps = detectSandboxCapabilities();
const sandboxLane =
  Boolean(process.env.CHECKSTACK_IT) && Boolean(process.env.CHECKSTACK_IT_SANDBOX);

/** The per-run cap only contains a bomb on a host with all of these. */
const containmentHost =
  caps.platform === "linux" &&
  caps.wrapper === "bwrap" &&
  caps.userNsCreatable &&
  caps.rlimitNative;

/** Never start a bomb on a host that cannot contain it: fail the test instead. */
function requireContainmentHost(): void {
  if (!containmentHost) {
    throw new Error("refusing to run a fork bomb: this host cannot contain it (see the first test)");
  }
}

/** Can the supervisor still spawn a process right now? */
function supervisorCanFork(): boolean {
  const r = Bun.spawnSync(["sh", "-c", "echo alive"]);
  return (
    r.exitCode === 0 && new TextDecoder().decode(r.stdout).trim() === "alive"
  );
}

/** A sleep length no other process on the host uses, to find bomb children. */
const BOMB_SLEEP_SECONDS = 4127;

/**
 * True once no `sleep <BOMB_SLEEP_SECONDS>` process is left. The PID namespace
 * teardown is asynchronous, so poll briefly before declaring a leak.
 */
async function noBombChildLeft(): Promise<boolean> {
  const deadline = Date.now() + 3000;
  while (Date.now() < deadline) {
    const r = Bun.spawnSync(["pgrep", "-f", `sleep ${BOMB_SLEEP_SECONDS}`]);
    // pgrep exits 1 when nothing matches.
    if (r.exitCode === 1) return true;
    await Bun.sleep(100);
  }
  return false;
}

describe.skipIf(!sandboxLane)("per-run fork-bomb containment (real bwrap)", () => {
  // The cap is per-run-isolated only when the bwrap user namespace can actually
  // be created and rlimits are enforceable; mirror exactly the in-container
  // target.
  it("runs on a host with bwrap, a creatable user namespace and native rlimits", () => {
    expect({
      platform: caps.platform,
      wrapper: caps.wrapper,
      userNsCreatable: caps.userNsCreatable,
      rlimitNative: caps.rlimitNative,
    }).toEqual({
      platform: "linux",
      wrapper: "bwrap",
      userNsCreatable: true,
      rlimitNative: true,
    });
  });

  it("caps a shell fork bomb and keeps the supervisor alive", async () => {
    requireContainmentHost();
    // A low maxProcesses so the cap bites quickly and deterministically.
    const policy: SandboxPolicy = sandboxPolicySchema.parse({
      ...DEFAULT_SANDBOX_PROFILE,
      resources: { ...DEFAULT_SANDBOX_PROFILE.resources, maxProcesses: 64 },
    });
    registerSandboxPolicyProvider(async () => policy);

    const start = Date.now();
    const res = await defaultShellScriptRunner.run({
      script: ":(){ :|:& };:",
      timeoutMs: 8000,
    });
    const elapsed = Date.now() - start;

    // The run fails cleanly (the cap kills the bomb), WITHOUT timing out, and
    // every other layer stays enforced with no downgrades.
    expect(res.timedOut).toBe(false);
    expect(elapsed).toBeLessThan(8000);
    expect(res.sandbox?.enforced.resources).toBe(true);
    expect(res.sandbox?.enforced.filesystem).toBe(true);
    expect(res.sandbox?.enforced.network).toBe(true);
    expect(res.sandbox?.enforced.privilege).toBe(true);
    expect(res.sandbox?.downgrades ?? []).toHaveLength(0);
    // The fork-bomb cap is genuinely enforced per-run, so there is NO
    // "RLIMIT_NPROC not applied" note on this wrapped path.
    expect(
      (res.sandbox?.notes ?? []).some((n) => n.note.includes("RLIMIT_NPROC")),
    ).toBe(false);
    // The load-bearing assertion: the supervisor survived the bomb.
    expect(supervisorCanFork()).toBe(true);
    // Bound above the run's own 8s timeout, so a slow host reports the run's
    // verdict instead of the test runner's.
  }, 20_000);

  it("caps an ESM spawn-loop bomb and keeps the supervisor alive", async () => {
    requireContainmentHost();
    const policy: SandboxPolicy = sandboxPolicySchema.parse({
      ...DEFAULT_SANDBOX_PROFILE,
      resources: { ...DEFAULT_SANDBOX_PROFILE.resources, maxProcesses: 64 },
    });
    registerSandboxPolicyProvider(async () => policy);

    // Spawn long-lived children until the kernel refuses one. Each spawn is
    // awaited, so the loop stops at the FIRST refusal (sync throw or async
    // `error` event) instead of hammering thousands of failed spawns; the
    // children are then killed so the script can return instead of keeping
    // the event loop alive until the run timeout. (The previous fire-and-forget
    // loop ended only when Bun happened to abort, so its duration depended on
    // the host: past the 5s test timeout on the CI runner.)
    const script = [
      'const { spawn } = await import("node:child_process");',
      "const children = [];",
      "let failure = null;",
      "while (children.length < 100000 && failure === null) {",
      "  let child;",
      "  try {",
      `    child = spawn("sleep", ["${BOMB_SLEEP_SECONDS}"], { stdio: "ignore" });`,
      "  } catch (e) {",
      "    failure = String((e && e.code) || e);",
      "    break;",
      "  }",
      "  failure = await new Promise((resolve) => {",
      '    child.once("spawn", () => resolve(null));',
      '    child.once("error", (e) => resolve(String(e.code || e.message)));',
      "  });",
      "  if (failure === null) children.push(child);",
      "}",
      'for (const c of children) c.kill("SIGKILL");',
      "export default { spawned: children.length, failure };",
    ].join("\n");

    const start = Date.now();
    const res = await defaultEsmScriptRunner.run({
      script,
      context: {},
      timeoutMs: 8000,
    });
    const elapsed = Date.now() - start;

    // The run always ends: the cap stops the loop (EAGAIN), starves Bun's own
    // threads so the interpreter aborts, or - seen on the GitHub runner - wedges
    // the starved interpreter until the run timeout kills the tree. All three
    // are the per-run RLIMIT_NPROC at work; the bomb never spawns freely, and
    // the tree-reaping and supervisor assertions below hold either way.
    expect(elapsed).toBeLessThan(12_000);
    expect(res.sandbox?.enforced.resources).toBe(true);
    expect(res.sandbox?.enforced.privilege).toBe(true);
    expect(res.sandbox?.downgrades ?? []).toHaveLength(0);
    // The cap bit. Either the script saw the kernel refuse a spawn below the
    // cap (EAGAIN) and reported it, or the cap also starved the Bun runtime's
    // own threads and the interpreter aborted: both end the bomb, and both are
    // the per-run RLIMIT_NPROC at work. What must never happen is the bomb
    // spawning freely.
    const result = res.result as { spawned?: number; failure?: string | null } | undefined;
    if (res.timedOut) {
      expect(result).toBeUndefined();
    } else if (result === undefined) {
      expect(res.error ?? res.stderr).toMatch(/abort|EAGAIN|Resource temporarily unavailable/i);
    } else {
      expect(result.failure).toBe("EAGAIN");
      expect(result.spawned ?? Number.POSITIVE_INFINITY).toBeLessThan(64);
    }
    // The per-run PID namespace reaped the whole tree: no bomb child outlives
    // the run (whichever way it ended).
    expect(await noBombChildLeft()).toBe(true);
    // The load-bearing assertion: the supervisor survived the bomb.
    expect(supervisorCanFork()).toBe(true);
  }, 20_000);

  it("still runs a benign script to success under the same fail-closed default", async () => {
    registerSandboxPolicyProvider(async () => DEFAULT_SANDBOX_PROFILE);
    const ok = await defaultShellScriptRunner.run({
      script: "echo hi; id -u",
      timeoutMs: 5000,
    });
    expect(ok.exitCode).toBe(0);
    // The script runs as the non-root supervisor uid by inheritance.
    expect(ok.stdout).toContain("hi");
    expect(ok.sandbox?.downgrades ?? []).toHaveLength(0);
  });
});
