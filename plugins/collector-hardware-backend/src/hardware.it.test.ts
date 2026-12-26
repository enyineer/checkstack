import { afterAll, beforeAll, expect, it } from "bun:test";
import { evaluateAssertionSet, normalizeAssertionSet } from "@checkstack/common";
import {
  connectSshExecClient,
  describeItService,
  itServices,
  type SshExecClient,
} from "@checkstack/test-utils-backend";
import { CpuCollector, DiskCollector, MemoryCollector } from "./collectors";
import { cpuResultContract } from "./collectors/cpu";
import { diskResultContract } from "./collectors/disk";
import { memoryResultContract } from "./collectors/memory";

// The hardware collectors gather host metrics by running `cat /proc/stat`,
// `free -m`, `df -BG` ... over SSH. They are driven here through the REAL SSH
// strategy against the OpenSSH container, so the parsers see genuine Linux
// output (the container's cgroup-visible host kernel numbers).
//
// Contract: a collector never fails on a metric that merely looks abnormal;
// it exposes values (usagePercent, usedPercent, ...) for assertions.

const { host, port, passwordUser, password } = itServices.ssh;

type Client = SshExecClient;

function verdictOf({
  rules,
  result,
}: {
  rules: Array<{ field: string; operator: string; value?: string | number | boolean }>;
  result: Record<string, unknown>;
}) {
  return evaluateAssertionSet({ set: normalizeAssertionSet(rules), result }).verdict;
}

describeItService("ssh", "hardware collectors over a real SSH connection", () => {
  let connected: Client;

  beforeAll(async () => {
    connected = await connectSshExecClient({
      host,
      port,
      username: passwordUser,
      password,
      timeout: 8000,
    });
  });

  afterAll(() => {
    connected?.close();
  });

  it("cpu: usage percent, load averages and core count parse from real /proc output", async () => {
    const out = await new CpuCollector().execute({
      config: { includeLoadAverage: true, includeCoreCount: true },
      client: connected.client,
      pluginId: "collector-hardware",
    });
    expect(out.error).toBeUndefined();
    expect(out.result.usagePercent).toBeGreaterThanOrEqual(0);
    expect(out.result.usagePercent).toBeLessThanOrEqual(100);
    expect(out.result.loadAvg1m).toBeGreaterThanOrEqual(0);
    expect(out.result.loadAvg5m).toBeGreaterThanOrEqual(0);
    expect(out.result.loadAvg15m).toBeGreaterThanOrEqual(0);
    expect(out.result.coreCount).toBeGreaterThanOrEqual(1);
    expect(
      verdictOf({
        rules: [{ field: "coreCount", operator: "greaterThanOrEqual", value: 1 }],
        result: out.result,
      }),
    ).toBe("healthy");
    for (const field of Object.keys(cpuResultContract.assertable)) {
      expect(out.result).toHaveProperty(field);
    }
  });

  it("cpu: the optional load average and core count fields are omitted when disabled", async () => {
    const out = await new CpuCollector().execute({
      config: { includeLoadAverage: false, includeCoreCount: false },
      client: connected.client,
      pluginId: "collector-hardware",
    });
    expect(out.error).toBeUndefined();
    expect(out.result.loadAvg1m).toBeUndefined();
    expect(out.result.coreCount).toBeUndefined();
  });

  it("memory: total, used, free and percent parse from real `free -m` output", async () => {
    const out = await new MemoryCollector().execute({
      config: { includeSwap: true, includeBuffersCache: false },
      client: connected.client,
      pluginId: "collector-hardware",
    });
    expect(out.error).toBeUndefined();
    expect(out.result.totalMb).toBeGreaterThan(0);
    expect(out.result.usedMb).toBeGreaterThan(0);
    expect(out.result.usedMb).toBeLessThanOrEqual(out.result.totalMb);
    expect(out.result.usedPercent).toBeGreaterThan(0);
    expect(out.result.usedPercent).toBeLessThanOrEqual(100);
    for (const field of Object.keys(memoryResultContract.assertable)) {
      if (field.startsWith("swap")) continue;
      expect(out.result).toHaveProperty(field);
    }
  });

  it("disk: / usage parses from real `df -BG` output and assertions evaluate on it", async () => {
    const out = await new DiskCollector().execute({
      config: { mountPoint: "/" },
      client: connected.client,
      pluginId: "collector-hardware",
    });
    expect(out.error).toBeUndefined();
    expect(out.result.mountPoint).toBe("/");
    expect(out.result.totalGb).toBeGreaterThan(0);
    expect(out.result.usedPercent).toBeGreaterThan(0);
    expect(out.result.usedPercent).toBeLessThanOrEqual(100);
    expect(
      verdictOf({
        rules: [{ field: "usedPercent", operator: "lessThanOrEqual", value: 100 }],
        result: out.result,
      }),
    ).toBe("healthy");
    expect(
      verdictOf({
        rules: [{ field: "usedPercent", operator: "lessThan", value: 0 }],
        result: out.result,
      }),
    ).not.toBe("healthy");
    for (const field of Object.keys(diskResultContract.assertable)) {
      expect(out.result).toHaveProperty(field);
    }
  });

  it("disk: a mount point that does not exist is not parsed into fake usage numbers", async () => {
    const out = await new DiskCollector().execute({
      config: { mountPoint: "/it-no-such-mount" },
      client: connected.client,
      pluginId: "collector-hardware",
    });
    expect(out.result.usedPercent).toBe(0);
    expect(out.result.totalGb).toBe(0);
  });

  it("disk: a shell-injection mount point is refused before anything runs (config error)", async () => {
    const out = await new DiskCollector().execute({
      config: { mountPoint: "/; touch /tmp/it-pwned" },
      client: connected.client,
      pluginId: "collector-hardware",
    });
    expect(out.error).toMatch(/unsafe characters/);
    const check = await connected.client.exec("test -e /tmp/it-pwned; echo $?");
    expect(check.stdout).toBe("1");
  });
});
