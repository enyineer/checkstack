/**
 * Rootless network egress via `slirp4netns` (the unprivileged fallback for the
 * privileged macvlan path in `network.ts` / `filesystem.ts`).
 *
 * Why this exists: the macvlan path needs CAP_NET_ADMIN (euid root) + a usable
 * host uplink + operator-supplied static addressing. The common rootless
 * container case (rootless Podman/Docker) has NONE of those but DOES have
 * unprivileged user namespaces. `slirp4netns` is the standard rootless plumbing:
 * it runs in the PARENT network namespace and creates a `tap0` device with a
 * userspace TCP/IP stack INSIDE the child's net namespace, NAT'ing egress out
 * through the parent. So the child gets real, addressed, routed egress with no
 * privilege — and we can filter THAT egress with nftables inside the same netns,
 * exactly like the macvlan path.
 *
 * Determinism (no TOCTOU): slirp4netns uses a fixed, built-in addressing plan —
 * subnet `10.0.2.0/24`, child endpoint `10.0.2.100`, gateway `10.0.2.2`. Unlike
 * macvlan there is nothing to pick from the host, so there is no collision/race
 * footgun and nothing to defer to operator env.
 *
 * Correctness of `enforced.network` (the load-bearing invariant): the egress
 * filter is loaded FAIL-CLOSED, BEFORE `tap0` even exists. The ordering is:
 *   1. the launcher creates a fresh user+net namespace with
 *      `unshare --user --map-root-user --net` (loopback only, routeless: no
 *      egress yet) and runs the inner shell in it as the namespace's mapped
 *      root,
 *   2. the inner shell loads the default-drop nft ruleset (default-drop egress +
 *      the allowlist accepts + the always-on metadata block; still no egress),
 *   3. it reports its PID ("namespace ready") to the launcher,
 *   4. the launcher runs `slirp4netns --configure` against that PID, which
 *      brings up the ADDRESSED `tap0`: now the ONLY reachable destinations are
 *      the ones the already-loaded ruleset permits,
 *   5. the launcher signals "network ready" back,
 *   6. the inner shell execs `bwrap` (joining that net namespace with
 *      `--share-net`), which runs the real command.
 * If slirp4netns never readies, or nft fails to load, the command never runs:
 * the launcher exits non-zero. There is no window in which traffic flows past
 * an un-loaded filter, so when this path is engaged `enforced.network` is
 * truthful.
 *
 * Why the LAUNCHER owns the namespace (not bwrap): loading nftables needs
 * CAP_NET_ADMIN in the user namespace that OWNS the net namespace. When bwrap
 * creates the namespaces itself, the sandboxed process ends up in a NESTED user
 * namespace (bwrap re-unshares to switch to the sandbox uid), so even with
 * `--cap-add` it holds no capability over its own net namespace and `nft`
 * fails with EPERM. With `unshare --map-root-user` the inner shell is that
 * namespace's root and can load the filter; bwrap then drops every capability
 * and maps the sandbox back to the supervisor uid in its own nested user
 * namespace, so the script cannot flush or rewrite the filter.
 *
 * Mechanism: a single launcher SHELL SCRIPT, passed as the text of `sh -c`, is
 * the wrapper prelude, with a pair of FIFOs for the two-way
 * ready handshake. Because `unshare` does not fork, the inner shell's `$$` is
 * the PID that holds the namespace, so it reports that PID itself (no
 * `--info-fd` parsing). `bwrap` is the only wrapper used here; nsjail's macvlan
 * path is preferred when privileged anyway.
 *
 * Everything below is PURE string/argv construction so it is fully testable
 * without a real `slirp4netns` (the end-to-end behavior is gated behind
 * `CHECKSTACK_IT`).
 */

import path from "node:path";
import type { SandboxResolvConf } from "./sandbox-resolv-conf";
import { shellQuote } from "./shell-quote";

/** slirp4netns built-in deterministic addressing (CIDR/gateway/endpoint). */
export const SLIRP4NETNS_TAP_DEVICE = "tap0";
export const SLIRP4NETNS_SUBNET_CIDR = "10.0.2.0/24";
export const SLIRP4NETNS_GATEWAY = "10.0.2.2";
export const SLIRP4NETNS_CHILD_IP = "10.0.2.100";

/**
 * Inputs for the rootless launcher script. All paths are absolute and supplied
 * by the runner.
 */
export interface RootlessLauncherInputs {
  /**
   * The `bwrap` argv that confines the command. Built by the filesystem layer
   * with `--share-net` (it joins the launcher's net namespace) and WITHOUT the
   * trailing `--`; the launcher appends the uid/gid mapping and `--`.
   */
  bwrapArgv: string[];
  /**
   * Path to the staged nftables ruleset file (loaded fail-closed inside). The
   * launcher keeps its own FIFOs next to it, so the runner removes them with
   * the directory even when the launcher was killed.
   */
  nftRulesetPath: string;
  /** Resolver file to bind over the host's one, when that cannot work inside. */
  resolvConf?: SandboxResolvConf;
}

/**
 * Build the inner `sh -c` script run INSIDE the launcher's user+net namespace
 * (as its mapped root). It:
 *  1. loads the nft ruleset (default-drop egress + allowlist + metadata block)
 *     FAIL-CLOSED: `set -e` exits non-zero if it cannot, so we never run
 *     unfiltered,
 *  2. reports its PID ("namespace ready") so the launcher can run slirp4netns,
 *  3. waits for "network ready",
 *  4. exec's the confined command (`bwrap ... -- <real command>`, passed as the
 *     inner shell's positional args).
 *
 * The command is forwarded as the inner shell's `"$@"` (the launcher receives
 * the real command as ITS positional args and threads it through), so the
 * command argv is NEVER string-spliced into the script body: no quoting of
 * caller-controlled argv is needed.
 */
export function buildRootlessInnerScript({
  nftRulesetPath,
}: {
  nftRulesetPath: string;
}): string {
  const quotedRuleset = shellQuote(nftRulesetPath);
  // The launcher wires the two ready FIFOs onto fd 9 (write: "namespace ready")
  // and fd 8 (read: "network ready") of this inner shell.
  return [
    "set -e",
    // Fail-closed egress filter: default-drop is installed BEFORE tap0 exists,
    // so there is no window where traffic flows past an un-loaded filter.
    `nft -f ${quotedRuleset}`,
    // Report our PID (the namespace holder: `unshare` does not fork) so the
    // launcher can attach slirp4netns. The newline completes the launcher's
    // line-based `read`; closing fd 9 also gives it EOF, so the launcher never
    // waits on a half-written line.
    String.raw`printf '%s\n' "$$" >&9`,
    "exec 9>&-",
    // Block until the launcher reports tap0 is up + addressed.
    "IFS= read -r _ <&8",
    "exec 8<&-",
    // exec the confined command, forwarded verbatim as positional args.
    'exec "$@"',
  ].join("\n");
}

/** Whether the bwrap argv already names a flag (e.g. a `--uid` drop). */
function hasFlag({ argv, flag }: { argv: string[]; flag: string }): boolean {
  return argv.includes(flag);
}

/**
 * Build the full launcher shell script. This is what the wrapper prelude
 * resolves to: the spawned argv is `["sh", "-c", script, name, ...command]`.
 * Never stage it as a file: this shell outlives the confined command, and a
 * shell goes on reading its script file after a child exits.
 *
 * The launcher orchestrates the rootless setup:
 *  - creates the two ready FIFOs,
 *  - spawns `unshare --user --map-root-user --net` running the inner script,
 *  - waits for the inner shell's PID ("namespace ready + filter loaded"),
 *  - runs `slirp4netns --configure --ready-fd <fd> <pid> tap0`,
 *  - signals "network ready" to the inner shell (which execs bwrap),
 *  - waits for the command + propagates its exit code.
 *
 * Any failure (nft, missing PID, slirp4netns) aborts the launcher non-zero
 * BEFORE the command runs: fail-closed.
 */
export function buildRootlessLauncherScript({
  bwrapArgv,
  nftRulesetPath,
  resolvConf,
}: RootlessLauncherInputs): string {
  const inner = buildRootlessInnerScript({ nftRulesetPath });
  const quotedBwrap = bwrapArgv.map((arg) => shellQuote(arg)).join(" ");
  const quotedInner = shellQuote(inner);
  // Inside the launcher's namespace the inner shell is mapped root, so bwrap's
  // default sandbox uid/gid would be 0. Map the sandbox back to the supervisor's
  // own ids unless the privilege layer already chose a drop target, so the
  // script keeps the uid it would have without the egress path.
  const idFlags = [
    hasFlag({ argv: bwrapArgv, flag: "--gid" }) ? "" : '--gid "$host_gid"',
    hasFlag({ argv: bwrapArgv, flag: "--uid" }) ? "" : '--uid "$host_uid"',
  ]
    .filter((flag) => flag !== "")
    .join(" ");
  // After the read-only /etc bind of the bwrap argv, so it lands on top of it.
  const resolvFlags =
    resolvConf === undefined
      ? ""
      : `--ro-bind "$work/resolv.conf" ${shellQuote(resolvConf.destination)}`;
  const writeResolvConf =
    resolvConf === undefined
      ? ""
      : `printf '%s' ${shellQuote(resolvConf.content)} >"$work/resolv.conf"\n`;
  const workTemplate = shellQuote(
    path.join(path.dirname(nftRulesetPath), "slirp.XXXXXX"),
  );
  const bwrapInvocation = [quotedBwrap, resolvFlags, idFlags]
    .filter((part) => part !== "")
    .join(" ");
  return String.raw`#!/bin/sh
# Rootless egress launcher (slirp4netns + fail-closed nftables). Generated by
# @checkstack/backend-api script sandbox. Do not edit.
#
# fd map:
#   3  slirp4netns --ready-fd -> slirp_ready FIFO (slirp writes when tap0 up)
#   6  launcher's read-write handle on net_ready (see below)
#   8  inner "network ready"  <- net_ready FIFO (launcher writes when tap0 up)
#   9  inner "namespace ready"-> ns_ready  FIFO (inner writes its PID after nft)
set -eu

work="$(mktemp -d ${workTemplate})"
ns_ready="$work/ns_ready"
net_ready="$work/net_ready"
slirp_ready="$work/slirp_ready"
mkfifo "$ns_ready" "$net_ready" "$slirp_ready"
${writeResolvConf}# Hold net_ready open READ-WRITE on fd 6 for the whole run. Opening a FIFO for
# read blocks until some process holds it open for write, and the inner shell
# opens net_ready for read (8<) while the launcher is still blocked reading
# ns_ready: without a writer already attached the two sides wait on each other
# forever. An O_RDWR open of a FIFO never blocks on Linux, so with fd 6 held the
# inner read-open returns at once; the launcher later releases the inner shell
# by writing to fd 6. The line sits in the FIFO buffer, so that write never
# blocks either, even when the inner shell has already died.
exec 6<>"$net_ready"

slirp_pid=""
ns_pid=""
cleanup() {
  status=$?
  if [ -n "$slirp_pid" ]; then kill "$slirp_pid" 2>/dev/null || true; fi
  rm -rf "$work" 2>/dev/null || true
  exit "$status"
}
trap cleanup EXIT INT TERM

fail_closed() {
  echo "rootless-egress: $2" >&2
  if [ -n "$ns_pid" ]; then
    kill "$ns_pid" 2>/dev/null || true
    wait "$ns_pid" 2>/dev/null || true
  fi
  exit "$1"
}

host_uid="$(id -u)"
host_gid="$(id -g)"

# Create the user+net namespace and run the inner script in it as mapped root.
# The real command arrives as the launcher's own "$@" and is threaded verbatim
# behind the bwrap argv into the inner shell's positional args (no string
# splicing of caller argv). fd 6 is closed in the inner shell so the sandboxed
# process never inherits a writable end of the handshake.
unshare --user --map-root-user --net -- \
  sh -c ${quotedInner} checkstack-rootless-egress \
  ${bwrapInvocation} -- "$@" \
  6>&- 9>"$ns_ready" 8<"$net_ready" &
ns_pid=$!

# Wait for the inner shell to load the filter and report the namespace PID. EOF
# without a PID means the namespace or the filter could not be set up.
child_pid=""
IFS= read -r child_pid <"$ns_ready" || true
case "$child_pid" in
  ''|*[!0-9]*)
    fail_closed 70 "namespace setup or nft filter load failed; the command was not run"
    ;;
esac

# Bring up tap0 inside the namespace with slirp4netns' deterministic addressing.
# The nft filter is ALREADY loaded (default-drop), so egress opens ONLY to the
# permitted destinations: never an unfiltered window.
slirp4netns --configure --mtu=65520 --disable-host-loopback \
  --ready-fd=3 "$child_pid" ${SLIRP4NETNS_TAP_DEVICE} \
  3>"$slirp_ready" >/dev/null 2>"$work/slirp_err" &
slirp_pid=$!
# slirp4netns writes a single "1" (no newline) and closes the fd, so read one
# byte instead of a line. An empty result means it exited without readying tap0.
slirp_ok="$(head -c 1 <"$slirp_ready" || true)"
if [ -z "$slirp_ok" ]; then
  cat "$work/slirp_err" >&2 2>/dev/null || true
  fail_closed 71 "slirp4netns failed to ready tap0; the command was not run"
fi

# Tell the inner shell tap0 is up; it then execs the confined command.
printf 'ready\n' >&6

# Propagate the command's exit code. Under set -e a non-zero exit makes wait
# itself fail, which fires the EXIT trap with that status; the explicit
# "|| exit STATUS" makes the propagation path obvious to a reader.
wait "$ns_pid" || exit $?
`;
}

/** How the launcher above ends when it refused to run the command. */
const LAUNCHER_REFUSALS: ReadonlySet<number> = new Set([70, 71]);
const LAUNCHER_REFUSAL_LINE = /^rootless-egress: (.+; the command was not run)$/m;

/**
 * Why the launcher did not run the command, or `undefined` when it did. The exit
 * code alone does not tell: a script may end with 70 itself.
 */
export function launcherRefusal({
  exitCode,
  stderr,
}: {
  exitCode: number;
  stderr: string;
}): string | undefined {
  if (!LAUNCHER_REFUSALS.has(exitCode)) return undefined;
  return LAUNCHER_REFUSAL_LINE.exec(stderr)?.[1];
}
