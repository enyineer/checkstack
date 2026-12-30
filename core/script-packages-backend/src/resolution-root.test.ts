import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtemp, mkdir, realpath, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { PackageSync } from "./package-sync";
import {
  createScriptPackageRootService,
  resolveResolutionRoot,
  resolveResolutionRootFromStore,
} from "./resolution-root";
import { storePaths } from "./data-dir";

describe("resolveResolutionRoot", () => {
  let storeRoot: string;

  beforeEach(async () => {
    storeRoot = path.join(await mkdtemp(path.join(tmpdir(), "cs-resroot-")), "store");
    await mkdir(storeRoot, { recursive: true });
  });
  afterEach(async () => {
    await rm(path.dirname(storeRoot), { recursive: true, force: true });
  });

  async function materialize(hash: string) {
    const paths = storePaths(storeRoot);
    await mkdir(path.join(paths.trees, hash, "node_modules"), {
      recursive: true,
    });
    await symlink(path.join("trees", hash), paths.current);
  }

  test("returns mode:none when no packages are configured", async () => {
    const res = await resolveResolutionRoot({
      desiredLockfileHash: null,
      storeRoot,
    });
    expect(res.mode).toBe("none");
  });

  test("returns mode:ready with the tree itself, not the current link", async () => {
    await materialize("hash-1");
    const res = await resolveResolutionRoot({
      desiredLockfileHash: "hash-1",
      storeRoot,
    });
    expect(res.mode).toBe("ready");
    if (res.mode === "ready") {
      expect(res.root).toBe(
        await realpath(path.join(storePaths(storeRoot).trees, "hash-1")),
      );
    }
  });

  test("returns mode:notReady when packages desired but nothing materialized", async () => {
    const res = await resolveResolutionRoot({
      desiredLockfileHash: "hash-1",
      storeRoot,
      hostLabel: "satellite",
    });
    expect(res.mode).toBe("notReady");
    if (res.mode === "notReady") {
      expect(res.reason).toContain("not ready on this satellite");
      expect(res.reason).toContain("none materialized");
    }
  });

  test("waits for packages that are being put in place, and only then", async () => {
    const sync = new PackageSync();
    const finish = sync.begin();
    const bySet = resolveResolutionRoot({ desiredLockfileHash: "hash-1", storeRoot, sync });
    const byStore = resolveResolutionRootFromStore(storeRoot, sync);
    await Bun.sleep(20);
    await materialize("hash-1");
    finish();
    expect((await bySet).mode).toBe("ready");
    expect((await byStore).mode).toBe("ready");

    // In place already: later work in progress holds nothing up.
    sync.begin();
    expect((await resolveResolutionRootFromStore(storeRoot, sync)).mode).toBe("ready");
  });

  test("does not wait for a sync that failed or never ends", async () => {
    const sync = new PackageSync();
    await sync.track({ work: Promise.reject(new Error("offline")) }).catch(() => {});
    expect((await resolveResolutionRootFromStore(storeRoot, sync)).mode).toBe("none");
    sync.begin();
    const startedAt = Date.now();
    await sync.settled({ timeoutMs: 30 });
    expect(Date.now() - startedAt).toBeLessThan(5000);
  });

  test("returns mode:notReady when current points at a DIFFERENT hash", async () => {
    await materialize("old-hash");
    const res = await resolveResolutionRoot({
      desiredLockfileHash: "new-hash",
      storeRoot,
    });
    expect(res.mode).toBe("notReady");
    if (res.mode === "notReady") {
      expect(res.reason).toContain("have old-hash");
    }
  });

  test("returns mode:notReady when current exists but the tree lacks node_modules", async () => {
    const paths = storePaths(storeRoot);
    await mkdir(path.join(paths.trees, "hash-1"), { recursive: true });
    await symlink(path.join("trees", "hash-1"), paths.current);
    const res = await resolveResolutionRoot({
      desiredLockfileHash: "hash-1",
      storeRoot,
    });
    expect(res.mode).toBe("notReady");
  });

  test("the service answers for the configured or the installed set", async () => {
    await materialize("old-hash");
    let configured: string | null | undefined = "new-hash";
    const service = createScriptPackageRootService({
      storeRoot,
      hostLabel: "satellite",
      configuredHash: async () => configured,
    });
    expect((await service.resolve({ set: "configured" })).mode).toBe("notReady");
    expect((await service.resolve({ set: "installed" })).mode).toBe("ready");
    configured = "old-hash";
    expect((await service.resolve({ set: "configured" })).mode).toBe("ready");
    configured = null;
    expect((await service.resolve({ set: "configured" })).mode).toBe("none");
    // Not told yet (a satellite before its first message): what is installed.
    configured = undefined;
    expect((await service.resolve({ set: "configured" })).mode).toBe("ready");
  });
});
