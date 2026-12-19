import { spawn, type Subprocess } from "bun";
import { realpathSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { trackSubprocess } from "./tracked-subprocess";
import { detectSandboxCapabilities } from "./script-sandbox/capabilities";
import { pickSafeEnv } from "./script-sandbox/env-guard";
import {
  sandboxPolicySchema,
  type SandboxPolicyInput,
} from "./script-sandbox/policy";
import {
  type EffectiveSandbox,
  SandboxUnavailableError,
  type SandboxDowngrade,
} from "./script-sandbox/report";
import { buildSpawnHardening } from "./script-sandbox/wrapper";

/**
 * Runs ONE long-lived program inside the script sandbox (bubblewrap
 * namespaces, rootless slirp4netns egress with the fail-closed nftables filter,
 * rlimits) and streams its stdout to the caller line by line.
 *
 * The ESM and shell runners are built for "run a user script, get a result".
 * A browser check needs the same kernel-level confinement for a different
 * shape: a worker that talks a line protocol, with its OWN network policy (any
 * destination except the check's blocked ranges) and its own resource caps. So
 * the caller supplies the whole {@link SandboxPolicyInput} here instead of the
 * global script policy, and this runner never degrades: a layer that cannot be
 * enforced refuses the run (`unavailable`), it never spawns unconfined.
 *
 * Lifecycle guarantees: the child leads its own process group, a timeout kills
 * the whole group (not just the wrapper), the scratch directory is removed on
 * every exit path, and the child is registered with the subprocess tracker so
 * a stopping backend never leaves it behind.
 */

export interface SandboxedProcessSpec {
  /** The complete policy to enforce. `onUnavailable` is forced to `fail`. */
  policy: SandboxPolicyInput;
  /** Absolute paths bound read-only into the namespace (installs, package dirs). */
  readOnlyPaths?: readonly string[];
  /** Extra environment for the child (the sandbox denylist is applied). */
  env?: Record<string, string>;
  /**
   * Called once the per-run scratch directory exists (it is the child's
   * writable CWD). Stage the files the program needs there and return the argv
   * to run INSIDE the sandbox.
   */
  stage(input: { scratchDir: string }): Promise<{ cmd: string[] }>;
  /** Written to the child's stdin, then stdin is closed. */
  stdin?: string;
  /** Wall-clock budget for the whole run. */
  timeoutMs: number;
  /** Kills the whole process group when it aborts. */
  signal?: AbortSignal;
  /** One call per complete stdout line. */
  onStdoutLine?: (line: string) => void;
  /** Largest accepted single stdout line (default 16 MiB); longer lines kill the run. */
  maxLineBytes?: number;
  /** Total stdout bytes accepted (default 64 MiB); more kills the run. */
  maxStdoutBytes?: number;
  /** Stderr kept for diagnostics (default 64 KiB, the tail is dropped). */
  maxStderrBytes?: number;
}

export type SandboxedProcessResult =
  | {
      kind: "unavailable";
      /** Why the sandbox cannot be enforced on this host. */
      downgrades: SandboxDowngrade[];
      message: string;
    }
  | {
      kind: "finished";
      exitCode: number | null;
      timedOut: boolean;
      /** The child was killed for exceeding the stdout caps. */
      outputExceeded: boolean;
      stderr: string;
      sandbox: EffectiveSandbox;
    };

/** Bun's spawn gained `detached`; keep the call typed without a cast. */
interface DetachedSpawnOptions {
  detached: true;
}

function killGroup({ proc }: { proc: Subprocess | undefined }): void {
  if (proc === undefined) return;
  const pid = proc.pid;
  if (typeof pid === "number" && pid > 0) {
    try {
      // The child leads its own process group (detached), so this reaches the
      // launcher, bwrap and everything the program started.
      process.kill(-pid, "SIGKILL");
    } catch {
      // Group already gone.
    }
  }
  try {
    proc.kill("SIGKILL");
  } catch {
    // Already exited.
  }
}

async function pumpStdout({
  stream,
  onLine,
  maxLineBytes,
  maxStdoutBytes,
  onExceeded,
}: {
  stream: ReadableStream<Uint8Array>;
  onLine: ((line: string) => void) | undefined;
  maxLineBytes: number;
  maxStdoutBytes: number;
  onExceeded: () => void;
}): Promise<void> {
  const decoder = new TextDecoder();
  let pending = "";
  let total = 0;
  const reader = stream.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxStdoutBytes) {
      onExceeded();
      return;
    }
    pending += decoder.decode(value, { stream: true });
    let newline = pending.indexOf("\n");
    while (newline !== -1) {
      const line = pending.slice(0, newline);
      pending = pending.slice(newline + 1);
      if (line.length > maxLineBytes) {
        onExceeded();
        return;
      }
      onLine?.(line);
      newline = pending.indexOf("\n");
    }
    if (pending.length > maxLineBytes) {
      onExceeded();
      return;
    }
  }
  pending += decoder.decode();
  if (pending.length > 0) onLine?.(pending);
}

async function readStderrTail({
  stream,
  maxBytes,
}: {
  stream: ReadableStream<Uint8Array>;
  maxBytes: number;
}): Promise<string> {
  const decoder = new TextDecoder();
  let text = "";
  const reader = stream.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (text.length < maxBytes) text += decoder.decode(value, { stream: true });
  }
  return text.slice(0, maxBytes);
}

/** Run one program inside the sandbox. See the module comment. */
export async function runSandboxedProcess({
  policy: policyInput,
  readOnlyPaths,
  env,
  stage,
  stdin,
  timeoutMs,
  signal,
  onStdoutLine,
  maxLineBytes = 16 * 1024 * 1024,
  maxStdoutBytes = 64 * 1024 * 1024,
  maxStderrBytes = 64 * 1024,
}: SandboxedProcessSpec): Promise<SandboxedProcessResult> {
  const caps = detectSandboxCapabilities();
  const policy = sandboxPolicySchema.parse({
    ...policyInput,
    enabled: true,
    onUnavailable: "fail",
  });

  const scratchDir = await mkdtemp(path.join(tmpdir(), "checkstack-sandboxed-"));
  const nftRulesetPath = path.join(scratchDir, "egress.nft");
  const rootlessLauncherPath = path.join(scratchDir, "rootless-egress.sh");

  let proc: Subprocess<"pipe", "pipe", "pipe"> | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let detachAbort: (() => void) | undefined;
  try {
    let hardening;
    try {
      hardening = buildSpawnHardening({
        policy,
        caps,
        baseEnv: pickSafeEnv(),
        // HOME is the writable scratch dir: Chromium and most tools want one.
        envOverrides: { HOME: scratchDir, ...env },
        filesystem: {
          scratchDir,
          interpreterPath: realpathSync(process.execPath),
          extraReadOnlyPaths: readOnlyPaths,
        },
        nftRulesetPath,
        rootlessLauncherPath,
        appliesNodeMemoryCap: true,
      });
    } catch (error) {
      if (error instanceof SandboxUnavailableError) {
        return {
          kind: "unavailable",
          downgrades: error.downgrades,
          message: error.message,
        };
      }
      throw error;
    }

    if (hardening.nftRuleset !== undefined) {
      await writeFile(nftRulesetPath, hardening.nftRuleset, "utf8");
    }
    if (hardening.rootlessLauncher !== undefined) {
      await writeFile(rootlessLauncherPath, hardening.rootlessLauncher, {
        encoding: "utf8",
        mode: 0o700,
      });
    }

    const { cmd } = await stage({ scratchDir });
    const detached: DetachedSpawnOptions = { detached: true };
    proc = trackSubprocess(
      spawn({
        cmd: hardening.wrapCmd(cmd),
        cwd: scratchDir,
        env: { ...hardening.env, ...hardening.nodeMemoryFlagEnv },
        stdin: "pipe",
        stdout: "pipe",
        stderr: "pipe",
        ...detached,
      }),
    );
    const running = proc;

    let timedOut = false;
    let outputExceeded = false;
    timer = setTimeout(() => {
      timedOut = true;
      killGroup({ proc: running });
    }, timeoutMs);

    const onAbort = () => killGroup({ proc: running });
    if (signal?.aborted) onAbort();
    else signal?.addEventListener("abort", onAbort, { once: true });
    detachAbort = () => signal?.removeEventListener("abort", onAbort);

    if (stdin !== undefined) running.stdin.write(stdin);
    void running.stdin.end();

    const [, stderr, exitCode] = await Promise.all([
      pumpStdout({
        stream: running.stdout,
        onLine: onStdoutLine,
        maxLineBytes,
        maxStdoutBytes,
        onExceeded: () => {
          outputExceeded = true;
          killGroup({ proc: running });
        },
      }),
      readStderrTail({ stream: running.stderr, maxBytes: maxStderrBytes }),
      running.exited,
    ]);

    return {
      kind: "finished",
      exitCode,
      timedOut,
      outputExceeded,
      stderr,
      sandbox: hardening.effective,
    };
  } finally {
    if (timer !== undefined) clearTimeout(timer);
    detachAbort?.();
    killGroup({ proc });
    await rm(scratchDir, { recursive: true, force: true }).catch(() => {
      // Best effort; the OS reaps the temp directory.
    });
  }
}
