import { afterAll, describe, expect, it } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  cpusFromQuota,
  effectiveCpuCount,
  parseCgroupV1Quota,
  parseCgroupV2CpuMax,
  cgroupDirsUp,
  parseProcCgroup,
  readCgroupCpuLimit,
} from "./cpu-count";

const roots: string[] = [];
afterAll(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

/** A fake `/sys/fs/cgroup` with the given files. */
function cgroup(files: Record<string, string>): string {
  const root = mkdtempSync(path.join(tmpdir(), "cgroup-fixture-"));
  roots.push(root);
  for (const [name, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
    writeFileSync(path.join(root, name), content);
  }
  return root;
}

describe("cgroup quota parsing", () => {
  it("cgroup v2: quota over period", () => {
    expect(parseCgroupV2CpuMax({ content: "200000 100000\n" })).toBe(2);
    expect(parseCgroupV2CpuMax({ content: "400000 100000" })).toBe(4);
  });

  it("cgroup v2: `max` means no limit", () => {
    expect(parseCgroupV2CpuMax({ content: "max 100000\n" })).toBeUndefined();
  });

  it("a fractional quota rounds down but never below one CPU", () => {
    expect(parseCgroupV2CpuMax({ content: "350000 100000" })).toBe(3);
    expect(parseCgroupV2CpuMax({ content: "50000 100000" })).toBe(1);
    expect(cpusFromQuota({ quota: 150, period: 100 })).toBe(1);
  });

  it("cgroup v1: -1 means no limit, a positive quota is divided by the period", () => {
    expect(
      parseCgroupV1Quota({ quotaContent: "-1\n", periodContent: "100000\n" }),
    ).toBeUndefined();
    expect(
      parseCgroupV1Quota({
        quotaContent: "200000\n",
        periodContent: "100000\n",
      }),
    ).toBe(2);
  });

  it("garbage is no limit, not a crash", () => {
    expect(parseCgroupV2CpuMax({ content: "" })).toBeUndefined();
    expect(parseCgroupV2CpuMax({ content: "abc def" })).toBeUndefined();
    expect(
      parseCgroupV1Quota({ quotaContent: "x", periodContent: "0" }),
    ).toBeUndefined();
  });
});

describe("readCgroupCpuLimit (fixture files)", () => {
  it("reads cgroup v2 cpu.max", () => {
    expect(
      readCgroupCpuLimit({ root: cgroup({ "cpu.max": "200000 100000\n" }) }),
    ).toBe(2);
  });

  it("reads cgroup v1 cpu/cpu.cfs_*", () => {
    const root = cgroup({
      "cpu/cpu.cfs_quota_us": "300000\n",
      "cpu/cpu.cfs_period_us": "100000\n",
    });
    expect(readCgroupCpuLimit({ root })).toBe(3);
  });

  it("reads cgroup v1 on the combined cpu,cpuacct mount", () => {
    const root = cgroup({
      "cpu,cpuacct/cpu.cfs_quota_us": "100000\n",
      "cpu,cpuacct/cpu.cfs_period_us": "100000\n",
    });
    expect(readCgroupCpuLimit({ root })).toBe(1);
  });

  it("prefers v2 when both exist", () => {
    const root = cgroup({
      "cpu.max": "100000 100000",
      "cpu/cpu.cfs_quota_us": "800000",
      "cpu/cpu.cfs_period_us": "100000",
    });
    expect(readCgroupCpuLimit({ root })).toBe(1);
  });

  it("no cgroup files: no limit", () => {
    expect(readCgroupCpuLimit({ root: cgroup({}) })).toBeUndefined();
    expect(
      readCgroupCpuLimit({ root: "/definitely/not/here" }),
    ).toBeUndefined();
  });
});

/** A fixture `/sys/fs/cgroup` plus a `/proc/self/cgroup` file next to it. */
function withProc({
  files,
  proc,
}: {
  files: Record<string, string>;
  proc: string;
}) {
  const root = cgroup(files);
  const selfCgroupFile = path.join(
    root,
    "..",
    `proc-cgroup-${path.basename(root)}`,
  );
  writeFileSync(selfCgroupFile, proc);
  roots.push(selfCgroupFile);
  return { root, selfCgroupFile };
}

describe("nested cgroups (/proc/self/cgroup)", () => {
  it("v2: the limit on the process's own cgroup wins over an unlimited root", () => {
    const fx = withProc({
      files: {
        "cpu.max": "max 100000",
        "kubepods/pod1/ctr/cpu.max": "200000 100000",
      },
      proc: "0::/kubepods/pod1/ctr\n",
    });
    expect(readCgroupCpuLimit(fx)).toBe(2);
  });

  it("v2: a parent's tighter quota caps a looser child, the tightest wins", () => {
    const fx = withProc({
      files: {
        "cpu.max": "max 100000",
        "kubepods/cpu.max": "100000 100000",
        "kubepods/pod1/cpu.max": "max 100000",
        "kubepods/pod1/ctr/cpu.max": "400000 100000",
      },
      proc: "0::/kubepods/pod1/ctr\n",
    });
    expect(readCgroupCpuLimit(fx)).toBe(1);
  });

  it("v2: a limit only on the parent still applies to a child without cpu.max", () => {
    const fx = withProc({
      files: {
        "kubepods/cpu.max": "300000 100000",
        "kubepods/pod1/cpu.max": "max 100000",
      },
      proc: "0::/kubepods/pod1/ctr\n",
    });
    expect(readCgroupCpuLimit(fx)).toBe(3);
  });

  it("v1: follows the cpu,cpuacct line to the nested directory and up", () => {
    const fx = withProc({
      files: {
        "cpu,cpuacct/cpu.cfs_quota_us": "-1",
        "cpu,cpuacct/cpu.cfs_period_us": "100000",
        "cpu,cpuacct/docker/abc/cpu.cfs_quota_us": "200000",
        "cpu,cpuacct/docker/abc/cpu.cfs_period_us": "100000",
        "cpu,cpuacct/docker/cpu.cfs_quota_us": "100000",
        "cpu,cpuacct/docker/cpu.cfs_period_us": "100000",
      },
      proc: "12:memory:/docker/abc\n4:cpu,cpuacct:/docker/abc\n1:name=systemd:/docker/abc\n",
    });
    expect(readCgroupCpuLimit(fx)).toBe(1);
  });

  it("v1: a plain cpu controller mount works too", () => {
    const fx = withProc({
      files: {
        "cpu/job/cpu.cfs_quota_us": "300000",
        "cpu/job/cpu.cfs_period_us": "100000",
      },
      proc: "3:cpu:/job\n",
    });
    expect(readCgroupCpuLimit(fx)).toBe(3);
  });

  it("falls back to the root when /proc/self/cgroup is missing or leads nowhere", () => {
    const root = cgroup({ "cpu.max": "200000 100000" });
    expect(
      readCgroupCpuLimit({ root, selfCgroupFile: "/definitely/not/here" }),
    ).toBe(2);
    const lost = withProc({
      files: { "cpu.max": "200000 100000" },
      proc: "0::/does/not/exist\n",
    });
    expect(readCgroupCpuLimit(lost)).toBe(2);
  });

  it("a container at the root (path /) reads the root", () => {
    const fx = withProc({
      files: { "cpu.max": "300000 100000" },
      proc: "0::/\n",
    });
    expect(readCgroupCpuLimit(fx)).toBe(3);
  });

  it("garbage in /proc/self/cgroup is no crash and no limit from it", () => {
    const fx = withProc({
      files: { "cpu.max": "100000 100000" },
      proc: "nonsense\n\n::\n",
    });
    expect(readCgroupCpuLimit(fx)).toBe(1);
  });

  it("a path that climbs out of the cgroup root is never followed", () => {
    expect(
      cgroupDirsUp({ root: "/r", mount: "", cgroupPath: "/../../etc" }),
    ).toEqual(["/r"]);
    expect(cgroupDirsUp({ root: "/r", mount: "", cgroupPath: "/a/b" })).toEqual(
      ["/r/a/b", "/r/a", "/r"],
    );
  });

  it("parseProcCgroup reads v2 and v1 lines", () => {
    expect(parseProcCgroup({ content: "0::/x/y\n4:cpu,cpuacct:/z\n" })).toEqual(
      [
        { hierarchy: "0", controllers: [], path: "/x/y" },
        { hierarchy: "4", controllers: ["cpu", "cpuacct"], path: "/z" },
      ],
    );
  });

  it("effectiveCpuCount follows the nested cgroup", () => {
    const fx = withProc({
      files: { "kubepods/ctr/cpu.max": "200000 100000" },
      proc: "0::/kubepods/ctr\n",
    });
    expect(
      effectiveCpuCount({
        cgroupRoot: fx.root,
        selfCgroupFile: fx.selfCgroupFile,
        parallelism: () => 32,
      }),
    ).toBe(2);
  });
});

describe("effectiveCpuCount", () => {
  it("is the quota when it is below the host's cores (a 2-CPU pod on a 32-core node)", () => {
    expect(
      effectiveCpuCount({
        cgroupRoot: cgroup({ "cpu.max": "200000 100000" }),
        parallelism: () => 32,
      }),
    ).toBe(2);
  });

  it("is the host's cores when the quota is higher or absent", () => {
    expect(
      effectiveCpuCount({
        cgroupRoot: cgroup({ "cpu.max": "800000 100000" }),
        parallelism: () => 4,
      }),
    ).toBe(4);
    expect(
      effectiveCpuCount({
        cgroupRoot: cgroup({ "cpu.max": "max 100000" }),
        parallelism: () => 8,
      }),
    ).toBe(8);
    expect(
      effectiveCpuCount({ cgroupRoot: cgroup({}), parallelism: () => 6 }),
    ).toBe(6);
  });

  it("is at least 1", () => {
    expect(
      effectiveCpuCount({ cgroupRoot: cgroup({}), parallelism: () => 0 }),
    ).toBe(1);
  });
});
