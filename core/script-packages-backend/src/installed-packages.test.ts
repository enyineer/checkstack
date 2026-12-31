import { describe, expect, test } from "bun:test";
import { installedPackages, repairResolver, repairState } from "./installed-packages";

const spec = (name: string, version: string, enabled = true) => ({
  name,
  version,
  enabled,
});
const entry = (name: string, version: string) => ({
  name,
  version,
  integrity: `sha512-${name}${version}`,
});

describe("installedPackages", () => {
  test("reads the installed set from the lockfile, not from the edited allowlist", () => {
    const bunLock = JSON.stringify({
      lockfileVersion: 1,
      workspaces: { "": { dependencies: { lodash: "4.17.20" } } },
      packages: {},
    });
    expect(
      installedPackages({
        bunLock,
        manifest: [entry("lodash", "4.17.20")],
        allowed: [spec("lodash", "4.17.21"), spec("left-pad", "1.3.0")],
      }),
    ).toEqual([spec("lodash", "4.17.20")]);
  });

  test("without a lockfile uses the allowlist while it is what is installed", () => {
    const manifest = [
      entry("a", "1.0.0"),
      entry("dep", "1.0.0"),
      entry("dep", "2.0.0"),
    ];
    expect(
      installedPackages({
        bunLock: null,
        manifest,
        allowed: [spec("a", "1.0.0"), spec("off", "9.0.0", false)],
      }),
    ).toEqual([spec("a", "1.0.0")]);
    for (const allowed of [
      [spec("a", "1.1.0")],
      [spec("a", "1.0.0"), spec("new", "1.0.0")],
      // Switched off after the last installation: scripts still use it.
      [spec("a", "1.0.0"), spec("dep", "2.0.0", false)],
      [],
    ]) {
      expect(() =>
        installedPackages({ bunLock: null, manifest, allowed }),
      ).toThrow(/Install now/);
    }
  });
});

describe("repairResolver", () => {
  const repair = ({
    bunLock,
    resolved,
  }: {
    bunLock: string | null;
    resolved: string[];
  }) =>
    repairResolver({
      resolver: {
        resolve: async () => ({
          bunLock: "lock",
          packages: resolved.map((name) => ({
            entry: entry(name, "2.0.0"),
            blob: new Uint8Array(),
          })),
        }),
      },
      installState: {
        load: async () => ({
          lockfileHash: "h",
          status: "ready",
          manifest: [entry("a", "1.0.0"), entry("b", "1.0.0")],
          bunLock,
          totalSizeBytes: 0,
          lastInstalledAt: null,
          errorMessage: null,
        }),
      },
    }).resolve({ packages: [], ignoreScripts: true });

  test("refuses to drop an installed package that left the allowlist", async () => {
    await expect(repair({ bunLock: null, resolved: ["a"] })).rejects.toThrow(/Install now/);
  });

  test("passes the result on when every name is still there, or a lockfile is stored", async () => {
    const same = await repair({ bunLock: null, resolved: ["a", "b", "c"] });
    expect(same.packages).toHaveLength(3);
    const locked = await repair({ bunLock: "{}", resolved: ["a"] });
    expect(locked.packages).toHaveLength(1);
  });
});

test("a repair records only its success", async () => {
  const calls: string[] = [];
  const state = repairState({
    load: () => Promise.reject(new Error("unused")),
    setInstalling: async () => void calls.push("installing"),
    setError: async () => void calls.push("error"),
    setReady: async () => void calls.push("ready"),
  });
  await state.setInstalling();
  await state.setError("x");
  await state.setReady({
    lockfileHash: "h",
    manifest: [],
    bunLock: null,
    totalSizeBytes: 0,
  });
  expect(calls).toEqual(["ready"]);
});
