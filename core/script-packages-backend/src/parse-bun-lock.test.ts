import { describe, expect, test } from "bun:test";
import { lockedPackageJson, readBunLock, splitSpec } from "./parse-bun-lock";

describe("splitSpec", () => {
  test("splits a plain spec", () => {
    expect(splitSpec("leftpad@0.0.1")).toEqual({
      name: "leftpad",
      version: "0.0.1",
    });
  });
  test("splits a scoped spec", () => {
    expect(splitSpec("@acme/utils@1.2.3")).toEqual({
      name: "@acme/utils",
      version: "1.2.3",
    });
  });
  test("rejects a bare name", () => {
    expect(splitSpec("leftpad")).toBeUndefined();
  });
});

const lock = (
  dependencies: Record<string, string>,
  packages: Record<string, unknown[]>,
) => JSON.stringify({ workspaces: { "": { dependencies } }, packages });

describe("readBunLock", () => {
  test("reads a lockfile with trailing commas", () => {
    const { packages, dependencies } = readBunLock(`{
      "lockfileVersion": 1,
      "workspaces": { "": { "dependencies": { "leftpad": "0.0.1", }, }, },
      "packages": {
        "leftpad": ["leftpad@0.0.1", "", {}, "sha512-AAA=="],
        "@acme/utils": ["@acme/utils@1.2.3", "", { "dependencies": {} }, "sha512-BBB=="],
      }
    }`);
    expect(dependencies).toEqual({ leftpad: "0.0.1" });
    expect(packages.map(({ entry }) => entry)).toEqual([
      { name: "leftpad", version: "0.0.1", integrity: "sha512-AAA==" },
      { name: "@acme/utils", version: "1.2.3", integrity: "sha512-BBB==" },
    ]);
  });

  test("dedupes by integrity", () => {
    const { packages } = readBunLock(
      lock(
        {},
        {
          a: ["a@1.0.0", "", {}, "sha512-SAME=="],
          b: ["b@1.0.0", "", {}, "sha512-SAME=="],
        },
      ),
    );
    expect(packages).toHaveLength(1);
  });

  test("tells optional packages, and what only they need, from required ones", () => {
    const { packages } = readBunLock(
      lock(
        { watch: "1.0.0" },
        {
          watch: [
            "watch@1.0.0",
            "",
            {
              dependencies: { "@s/base": "1.0.0" },
              peerDependencies: { peer: "1", "opt-peer": "1" },
              optionalPeers: ["opt-peer"],
              optionalDependencies: { mac: "1.0.0" },
            },
            "sha512-watch",
          ],
          "@s/base": ["@s/base@1.0.0", "", {}, "sha512-base"],
          peer: ["peer@1.0.0", "", {}, "sha512-peer"],
          "opt-peer": ["opt-peer@1.0.0", "", {}, "sha512-optpeer"],
          mac: [
            "mac@1.0.0",
            "",
            { dependencies: { native: "1.0.0" }, os: "darwin" },
            "sha512-mac",
          ],
          "mac/native": ["native@1.0.0", "", {}, "sha512-native"],
        },
      ),
    );
    expect(
      Object.fromEntries(packages.map((p) => [p.entry.name, p.required])),
    ).toEqual({
      watch: true,
      "@s/base": true,
      peer: true,
      "opt-peer": false,
      mac: false,
      native: false,
    });
  });

  test("leaves tarball addresses out of the portable lockfile", () => {
    const { portable } = readBunLock(
      lock(
        { a: "1.0.0" },
        { a: ["a@1.0.0", "https://npm.acme.test/a.tgz", {}, "sha512-A"] },
      ),
    );
    expect(portable).not.toContain("npm.acme.test");
    expect(JSON.parse(lockedPackageJson(portable)).dependencies).toEqual({
      a: "1.0.0",
    });
  });

  test("refuses a needed package that is not from a registry", () => {
    expect(() =>
      readBunLock(
        lock({ a: "1.0.0" }, { a: ["a@github:x/a#1", {}, "x-a-1", "sha512-A"] }),
      ),
    ).toThrow(/a does not come from an npm registry/);
  });

  test("throws on invalid lockfile text", () => {
    expect(() => readBunLock("not json {{{")).toThrow(/invalid lockfile/i);
  });
});
