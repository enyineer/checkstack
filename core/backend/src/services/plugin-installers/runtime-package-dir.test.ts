import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  installedPackageVersion,
  needsRuntimeInstall,
  removeRuntimePackage,
  runtimePackageDir,
} from "./runtime-package-dir";

let runtimeDir: string;

const writePackage = ({
  packageName,
  version,
}: {
  packageName: string;
  version: string;
}) => {
  const dir = path.join(runtimeDir, "node_modules", packageName);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, "package.json"),
    JSON.stringify({ name: packageName, version }),
  );
  return dir;
};

beforeEach(() => {
  runtimeDir = fs.mkdtempSync(path.join(os.tmpdir(), "runtime-pkg-"));
});
afterEach(() => {
  fs.rmSync(runtimeDir, { recursive: true, force: true });
});

describe("runtimePackageDir", () => {
  it("resolves a scoped package under node_modules", () => {
    expect(
      runtimePackageDir({ runtimeDir, packageName: "@acme/widget" }),
    ).toBe(path.join(path.resolve(runtimeDir), "node_modules", "@acme", "widget"));
  });

  it("rejects a name that escapes node_modules", () => {
    expect(() =>
      runtimePackageDir({ runtimeDir, packageName: "../outside" }),
    ).toThrow("Invalid package name");
  });
});

describe("needsRuntimeInstall", () => {
  it("installs a missing package", () => {
    const pkgDir = runtimePackageDir({ runtimeDir, packageName: "@acme/widget" });
    expect(needsRuntimeInstall({ pkgDir, version: "1.0.0" })).toBe(true);
  });

  it("skips a package already on disk at the row's version", () => {
    const pkgDir = writePackage({ packageName: "@acme/widget", version: "1.0.0" });
    expect(installedPackageVersion({ pkgDir })).toBe("1.0.0");
    expect(needsRuntimeInstall({ pkgDir, version: "1.0.0" })).toBe(false);
  });

  it("reinstalls when stale files of another version are left on disk", () => {
    const pkgDir = writePackage({ packageName: "@acme/widget", version: "1.0.0" });
    expect(needsRuntimeInstall({ pkgDir, version: "2.0.0" })).toBe(true);
  });
});

describe("removeRuntimePackage", () => {
  it("removes the package and its emptied scope directory", () => {
    writePackage({ packageName: "@acme/widget", version: "1.0.0" });
    removeRuntimePackage({ runtimeDir, packageName: "@acme/widget" });
    expect(fs.existsSync(path.join(runtimeDir, "node_modules", "@acme"))).toBe(
      false,
    );
  });

  it("keeps the scope directory while a sibling package remains", () => {
    writePackage({ packageName: "@acme/widget", version: "1.0.0" });
    writePackage({ packageName: "@acme/other", version: "1.0.0" });
    removeRuntimePackage({ runtimeDir, packageName: "@acme/widget" });
    expect(
      fs.readdirSync(path.join(runtimeDir, "node_modules", "@acme")),
    ).toEqual(["other"]);
  });

  it("ignores a package that is not on disk", () => {
    expect(() =>
      removeRuntimePackage({ runtimeDir, packageName: "@acme/missing" }),
    ).not.toThrow();
  });
});
