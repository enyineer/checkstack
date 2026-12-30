import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { computeLockfileHash, packDir } from "@checkstack/script-packages-backend";
import { CoreToSatelliteMessageSchema } from "@checkstack/satellite-common";
import {
  SatelliteScriptPackages,
  type SatelliteScriptPackagesDeps,
} from "./satellite-script-packages";

/** A base64 archive holding one empty directory. */
async function fakeArchive(storeRoot: string): Promise<string> {
  const parentDir = path.dirname(storeRoot);
  await mkdir(path.join(parentDir, "leftpad@0.0.1@@@1"), { recursive: true });
  const bytes = await packDir({ parentDir, entryName: "leftpad@0.0.1@@@1" });
  return Buffer.from(bytes).toString("base64");
}

describe("SatelliteScriptPackages", () => {
  let storeRoot: string;
  let reports: {
    lockfileHash: string | null;
    status: string;
    errorMessage?: string;
  }[];

  beforeEach(async () => {
    storeRoot = path.join(await mkdtemp(path.join(tmpdir(), "cs-sat-sp-")), "store");
    reports = [];
  });
  afterEach(async () => {
    await rm(path.dirname(storeRoot), { recursive: true, force: true });
  });

  function makeDeps(
    overrides: Partial<SatelliteScriptPackagesDeps> = {},
  ): SatelliteScriptPackagesDeps {
    return {
      storeRoot,
      requestManifest: async () => ({
        entries: [{ name: "leftpad", version: "0.0.1", integrity: "sha-1" }],
      }),
      requestBlob: async () => null,
      reportState: (state) => reports.push(state),
      ...overrides,
    };
  }

  test("null hash reports ready with no tree", async () => {
    const sp = new SatelliteScriptPackages(makeDeps());
    await sp.reconcile(null);
    expect(sp.currentReadyHash).toBeNull();
    expect(reports.at(-1)).toEqual({ lockfileHash: null, status: "ready" });
  });

  test("degrades to error state when core does not return a blob", async () => {
    // requestBlob returns null -> reconcile fails -> error (no stale tree,
    // no registry access). This is the graceful-degradation path.
    const sp = new SatelliteScriptPackages(
      makeDeps({ requestBlob: async () => null }),
    );
    const hash = computeLockfileHash([
      { name: "leftpad", version: "0.0.1", integrity: "sha-1" },
    ]);
    await sp.reconcile(hash);
    expect(sp.currentReadyHash).toBeNull();
    const last = reports.at(-1);
    expect(last?.status).toBe("error");
    expect(last?.lockfileHash).toBe(hash);
    expect(last?.errorMessage).toContain("blob");
    // Reported syncing before erroring.
    expect(reports.some((r) => r.status === "syncing")).toBe(true);
  });

  test("coalesces concurrent reconcile requests to the latest hash", async () => {
    let manifestCalls = 0;
    let release: (() => void) | undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const sp = new SatelliteScriptPackages(
      makeDeps({
        requestManifest: async () => {
          manifestCalls++;
          if (manifestCalls === 1) await gate; // hold the first reconcile
          return { entries: [] };
        },
        requestBlob: async () => null,
      }),
    );

    const first = sp.reconcile("h1");
    // Second request arrives while the first is in-flight; should coalesce.
    const second = sp.reconcile("h2");
    release?.();
    await Promise.all([first, second]);

    expect(manifestCalls).toBe(2);
    // Final desired hash (h2) is what we converged toward.
    expect(reports.at(-1)?.lockfileHash).toBe("h2");
  });

  test("an empty package set installs, an empty answer for another set does not", async () => {
    const sp = new SatelliteScriptPackages(
      makeDeps({ requestManifest: async () => ({ entries: [] }) }),
    );
    await sp.reconcile("hash-of-packages");
    expect(reports.at(-1)?.status).toBe("error");
    await sp.reconcile(computeLockfileHash([]));
    expect(reports.at(-1)?.status).toBe("ready");
  }, 60_000);

  test("does not install a package list that is not the one asked for", async () => {
    const sp = new SatelliteScriptPackages(
      makeDeps({ requestBlob: async () => await fakeArchive(storeRoot) }),
    );
    const other = computeLockfileHash([
      { name: "other", version: "1.0.0", integrity: "sha-2" },
    ]);
    await sp.reconcile(other);
    expect(sp.currentReadyHash).toBeNull();
    expect(reports.at(-1)).toMatchObject({
      status: "error",
      errorMessage: expect.stringContaining("no package list"),
    });
  });

  test("does not build a tree from a package list whose lockfile is missing", async () => {
    const sp = new SatelliteScriptPackages(
      makeDeps({ requestBlob: async () => await fakeArchive(storeRoot) }),
    );
    await sp.reconcile("lock-1");
    expect(reports.at(-1)).toMatchObject({
      status: "error",
      errorMessage: expect.stringContaining("no package list for lock-1"),
    });
  });

  test("refuses an archive that does not match the hash core sent with it", async () => {
    const entries = [
      {
        name: "leftpad",
        version: "0.0.1",
        integrity: "sha-1",
        blobSha256: "0".repeat(64),
      },
    ];
    const lockfileHash = computeLockfileHash(entries);
    const message = CoreToSatelliteMessageSchema.parse({
      type: "script_package_manifest",
      lockfileHash,
      entries,
    });
    if (message.type !== "script_package_manifest") throw new Error("parse");
    const sp = new SatelliteScriptPackages(
      makeDeps({
        requestManifest: async () => ({ entries: message.entries }),
        requestBlob: async () => await fakeArchive(storeRoot),
      }),
    );
    await sp.reconcile(lockfileHash);
    expect(reports.at(-1)).toMatchObject({
      status: "error",
      errorMessage: expect.stringContaining("sha256"),
    });
  });

  test("tries a failed install again by itself", async () => {
    let online = false;
    const sp = new SatelliteScriptPackages(
      makeDeps({
        retryMs: 5,
        requestManifest: async () => {
          if (!online) throw new Error("connection lost");
          return { entries: [] };
        },
      }),
    );
    const hash = computeLockfileHash([]);
    await sp.reconcile(hash);
    expect(reports.at(-1)?.status).toBe("error");
    online = true;
    while (sp.currentReadyHash !== hash) await Bun.sleep(5);
  }, 60_000);
});
