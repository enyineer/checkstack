import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  createStoreRoot,
  installedPackageVersion,
  linkRuntimePackage,
  pruneRuntimeStore,
  releaseStoreRoot,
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

describe("install store", () => {
  const writeStorePackage = ({
    storeRoot,
    packageName,
    version,
  }: {
    storeRoot: string;
    packageName: string;
    version: string;
  }) => {
    const dir = path.join(storeRoot, "node_modules", packageName);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(
      path.join(dir, "package.json"),
      JSON.stringify({ name: packageName, version }),
    );
  };

  it("gives every install its own store root", () => {
    const a = createStoreRoot({ runtimeDir, label: "@acme/widget" });
    const b = createStoreRoot({ runtimeDir, label: "@acme/widget" });
    expect(a).not.toBe(b);
    expect(path.dirname(a)).toBe(path.join(runtimeDir, ".store"));
    releaseStoreRoot({ storeRoot: a });
    releaseStoreRoot({ storeRoot: b });
  });

  it("links the package path to the install's store, at a new real path per install", () => {
    const first = createStoreRoot({ runtimeDir, label: "widget" });
    writeStorePackage({ storeRoot: first, packageName: "@acme/widget", version: "1.0.0" });
    linkRuntimePackage({ runtimeDir, packageName: "@acme/widget", storeRoot: first });
    const pkgDir = runtimePackageDir({ runtimeDir, packageName: "@acme/widget" });
    expect(installedPackageVersion({ pkgDir })).toBe("1.0.0");
    const firstReal = fs.realpathSync(pkgDir);

    const second = createStoreRoot({ runtimeDir, label: "widget" });
    writeStorePackage({ storeRoot: second, packageName: "@acme/widget", version: "2.0.0" });
    linkRuntimePackage({ runtimeDir, packageName: "@acme/widget", storeRoot: second });
    expect(installedPackageVersion({ pkgDir })).toBe("2.0.0");
    expect(fs.realpathSync(pkgDir)).not.toBe(firstReal);
    releaseStoreRoot({ storeRoot: first });
    releaseStoreRoot({ storeRoot: second });
  });

  it("prunes store roots no package links to, and keeps installs in progress", () => {
    const old = createStoreRoot({ runtimeDir, label: "widget" });
    writeStorePackage({ storeRoot: old, packageName: "@acme/widget", version: "1.0.0" });
    linkRuntimePackage({ runtimeDir, packageName: "@acme/widget", storeRoot: old });
    releaseStoreRoot({ storeRoot: old });

    const current = createStoreRoot({ runtimeDir, label: "widget" });
    writeStorePackage({ storeRoot: current, packageName: "@acme/widget", version: "2.0.0" });
    linkRuntimePackage({ runtimeDir, packageName: "@acme/widget", storeRoot: current });
    releaseStoreRoot({ storeRoot: current });

    const inProgress = createStoreRoot({ runtimeDir, label: "other" });

    pruneRuntimeStore({ runtimeDir });
    expect(fs.existsSync(old)).toBe(false);
    expect(fs.existsSync(current)).toBe(true);
    expect(fs.existsSync(inProgress)).toBe(true);
    releaseStoreRoot({ storeRoot: inProgress });
  });

  it("removing a linked package deletes its store root", () => {
    const root = createStoreRoot({ runtimeDir, label: "widget" });
    writeStorePackage({ storeRoot: root, packageName: "@acme/widget", version: "1.0.0" });
    linkRuntimePackage({ runtimeDir, packageName: "@acme/widget", storeRoot: root });
    releaseStoreRoot({ storeRoot: root });

    removeRuntimePackage({ runtimeDir, packageName: "@acme/widget" });
    expect(fs.existsSync(root)).toBe(false);
  });

  it("keeps a bundle's store root while a sibling still links to it", () => {
    const root = createStoreRoot({ runtimeDir, label: "bundle" });
    for (const name of ["@acme/w-backend", "@acme/w-frontend"]) {
      writeStorePackage({ storeRoot: root, packageName: name, version: "1.0.0" });
      linkRuntimePackage({ runtimeDir, packageName: name, storeRoot: root });
    }
    releaseStoreRoot({ storeRoot: root });

    removeRuntimePackage({ runtimeDir, packageName: "@acme/w-backend" });
    expect(fs.existsSync(root)).toBe(true);
    removeRuntimePackage({ runtimeDir, packageName: "@acme/w-frontend" });
    expect(fs.existsSync(root)).toBe(false);
  });
});
