import { readFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import path from "node:path";

/**
 * How many CPUs this process may actually use.
 *
 * `os.availableParallelism()` and `navigator.hardwareConcurrency` report the
 * host's cores, not the container's CPU quota: a pod limited to 2 CPUs on a
 * 32-core node still reports 32. Whisper's thread count and the model
 * recommendation (`small.en` needs about 4 free cores) must follow the quota, or
 * a limited pod picks the slow model and oversubscribes its quota with threads.
 *
 * The quota is read from the cgroup filesystem:
 * - cgroup v2: `cpu.max` holds `<quota|max> <period>` (microseconds).
 * - cgroup v1: `cpu/cpu.cfs_quota_us` (`-1` for none) and `cpu/cpu.cfs_period_us`.
 *
 * Which directory: a container often does NOT own the cgroup root. Without a
 * cgroup namespace (or on a nested runtime) the limit sits on the process's own
 * cgroup or on one of its parents, so `/proc/self/cgroup` is followed (v2:
 * `0::/path`; v1: `N:cpu,cpuacct:/path`) and the path is walked up to the root.
 * The TIGHTEST quota on the way wins, because a parent's limit caps every child.
 * With no usable `/proc/self/cgroup` (or no cgroup files under it) the root is
 * read directly, as before.
 */
export const DEFAULT_CGROUP_ROOT = "/sys/fs/cgroup";
export const DEFAULT_SELF_CGROUP_FILE = "/proc/self/cgroup";

/** The CPUs a `quota / period` pair allows (fractions round down, at least 1), or undefined for "no limit". */
export function cpusFromQuota({
  quota,
  period,
}: {
  quota: number;
  period: number;
}): number | undefined {
  if (
    !Number.isFinite(quota) ||
    !Number.isFinite(period) ||
    quota <= 0 ||
    period <= 0
  )
    return undefined;
  return Math.max(1, Math.floor(quota / period));
}

/** Parse the content of a cgroup v2 `cpu.max` file. */
export function parseCgroupV2CpuMax({
  content,
}: {
  content: string;
}): number | undefined {
  const [quota, period] = content.trim().split(/\s+/);
  if (quota === undefined || period === undefined || quota === "max")
    return undefined;
  return cpusFromQuota({ quota: Number(quota), period: Number(period) });
}

/** Parse the contents of the cgroup v1 `cpu.cfs_quota_us` and `cpu.cfs_period_us` files. */
export function parseCgroupV1Quota({
  quotaContent,
  periodContent,
}: {
  quotaContent: string;
  periodContent: string;
}): number | undefined {
  return cpusFromQuota({
    quota: Number(quotaContent.trim()),
    period: Number(periodContent.trim()),
  });
}

function tryRead({ file }: { file: string }): string | undefined {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return undefined;
  }
}

type DirLimit = { found: boolean; limit: number | undefined };

/** Directories from `root/<mount>/<cgroupPath>` up to and including `root/<mount>`. Rejects a path that climbs out. */
export function cgroupDirsUp({
  root,
  mount,
  cgroupPath,
}: {
  root: string;
  mount: string;
  cgroupPath: string;
}): string[] {
  const segments = cgroupPath
    .split("/")
    .filter((segment) => segment !== "" && segment !== ".");
  if (segments.includes("..")) return [path.join(root, mount)];
  const dirs: string[] = [];
  for (let depth = segments.length; depth >= 0; depth--) {
    dirs.push(path.join(root, mount, ...segments.slice(0, depth)));
  }
  return dirs;
}

function readV2Dir({ dir }: { dir: string }): DirLimit {
  const content = tryRead({ file: path.join(dir, "cpu.max") });
  return content === undefined
    ? { found: false, limit: undefined }
    : { found: true, limit: parseCgroupV2CpuMax({ content }) };
}

function readV1Dir({ dir }: { dir: string }): DirLimit {
  const quotaContent = tryRead({ file: path.join(dir, "cpu.cfs_quota_us") });
  const periodContent = tryRead({ file: path.join(dir, "cpu.cfs_period_us") });
  return quotaContent === undefined || periodContent === undefined
    ? { found: false, limit: undefined }
    : {
        found: true,
        limit: parseCgroupV1Quota({ quotaContent, periodContent }),
      };
}

/** The tightest limit over several directories; `found` is true when any directory had cgroup files. */
function tightest({ results }: { results: DirLimit[] }): DirLimit {
  const found = results.some((r) => r.found);
  const limits = results.flatMap((r) =>
    r.limit === undefined ? [] : [r.limit],
  );
  return {
    found,
    limit: limits.length === 0 ? undefined : Math.min(...limits),
  };
}

/** One line of `/proc/self/cgroup`: `hierarchy-id:controllers:path`. */
export function parseProcCgroup({
  content,
}: {
  content: string;
}): Array<{ hierarchy: string; controllers: string[]; path: string }> {
  const entries: Array<{
    hierarchy: string;
    controllers: string[];
    path: string;
  }> = [];
  for (const line of content.split("\n")) {
    const first = line.indexOf(":");
    const second = line.indexOf(":", first + 1);
    if (first === -1 || second === -1) continue;
    entries.push({
      hierarchy: line.slice(0, first),
      controllers: line
        .slice(first + 1, second)
        .split(",")
        .filter((c) => c !== ""),
      path: line.slice(second + 1).trim(),
    });
  }
  return entries;
}

/** The limit from the process's OWN cgroup (and its parents); `found: false` when `/proc/self/cgroup` leads nowhere. */
function readSelfCgroupLimit({
  root,
  selfCgroupFile,
}: {
  root: string;
  selfCgroupFile: string;
}): DirLimit {
  const content = tryRead({ file: selfCgroupFile });
  if (content === undefined) return { found: false, limit: undefined };
  const results: DirLimit[] = [];
  for (const entry of parseProcCgroup({ content })) {
    if (entry.hierarchy === "0" && entry.controllers.length === 0) {
      for (const dir of cgroupDirsUp({
        root,
        mount: "",
        cgroupPath: entry.path,
      })) {
        results.push(readV2Dir({ dir }));
      }
    } else if (entry.controllers.includes("cpu")) {
      // The mount is named after the controllers of the line: `cpu,cpuacct` or `cpu`.
      const mounts = [
        ...new Set([entry.controllers.join(","), "cpu,cpuacct", "cpu"]),
      ];
      for (const mount of mounts) {
        for (const dir of cgroupDirsUp({
          root,
          mount,
          cgroupPath: entry.path,
        })) {
          results.push(readV1Dir({ dir }));
        }
      }
    }
  }
  return tightest({ results });
}

/** The cgroup ROOT's own limit (a container that owns the root, or no `/proc/self/cgroup`). */
function readRootLimit({ root }: { root: string }): number | undefined {
  const v2 = readV2Dir({ dir: root });
  if (v2.found) return v2.limit;
  for (const dir of ["cpu", "cpu,cpuacct"]) {
    const v1 = readV1Dir({ dir: path.join(root, dir) });
    if (v1.found) return v1.limit;
  }
  return undefined;
}

/**
 * The CPU limit of this container's cgroup (the tightest quota from the
 * process's own cgroup up to the root), or undefined when there is none (or it
 * cannot be read).
 */
export function readCgroupCpuLimit({
  root = DEFAULT_CGROUP_ROOT,
  selfCgroupFile = DEFAULT_SELF_CGROUP_FILE,
}: { root?: string; selfCgroupFile?: string } = {}): number | undefined {
  const own = readSelfCgroupLimit({ root, selfCgroupFile });
  return own.found ? own.limit : readRootLimit({ root });
}

/** The smaller of the machine's cores and the container's CPU quota (at least 1). */
export function effectiveCpuCount({
  cgroupRoot = DEFAULT_CGROUP_ROOT,
  selfCgroupFile = DEFAULT_SELF_CGROUP_FILE,
  parallelism = availableParallelism,
}: {
  cgroupRoot?: string;
  selfCgroupFile?: string;
  parallelism?: () => number;
} = {}): number {
  const cores = Math.max(1, parallelism());
  const limit = readCgroupCpuLimit({ root: cgroupRoot, selfCgroupFile });
  return limit === undefined ? cores : Math.max(1, Math.min(cores, limit));
}
