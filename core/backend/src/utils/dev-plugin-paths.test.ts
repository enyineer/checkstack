import { describe, expect, it } from "bun:test";
import {
  findPackageRoot,
  hasDevBackendPart,
  readPackageName,
  resolveDevPluginModule,
} from "./dev-plugin-paths";

describe("findPackageRoot", () => {
  const has = (...files: string[]) => (candidate: string) =>
    files.includes(candidate);

  it("finds the package.json next to a module in the package root", () => {
    expect(
      findPackageRoot({
        modulePath: "/repo/core/auth-backend/index.ts",
        exists: has("/repo/core/auth-backend/package.json"),
      }),
    ).toBe("/repo/core/auth-backend");
  });

  it("walks up from a nested entry file (src/index.ts)", () => {
    expect(
      findPackageRoot({
        modulePath: "/repo/core/auth-backend/src/index.ts",
        exists: has("/repo/core/auth-backend/package.json"),
      }),
    ).toBe("/repo/core/auth-backend");
  });

  it("picks the nearest package.json", () => {
    expect(
      findPackageRoot({
        modulePath: "/repo/plugins/x/src/deep/index.ts",
        exists: has("/repo/package.json", "/repo/plugins/x/package.json"),
      }),
    ).toBe("/repo/plugins/x");
  });

  it("returns undefined when no package.json exists above the module", () => {
    expect(
      findPackageRoot({ modulePath: "/a/b/index.ts", exists: () => false }),
    ).toBeUndefined();
  });
});

describe("resolveDevPluginModule", () => {
  const files = (pkg: unknown) => ({
    exists: () => true,
    readFile: () => JSON.stringify(pkg),
  });

  it("imports the package directory of the three-package form (via its main)", () => {
    expect(
      resolveDevPluginModule({
        pluginDir: "/repo/widget-backend",
        ...files({ main: "src/index.ts", checkstack: { type: "backend" } }),
      }),
    ).toBe("/repo/widget-backend");
  });

  it("imports the ./backend entry point of a single-package plugin", () => {
    expect(
      resolveDevPluginModule({
        pluginDir: "/repo/widget",
        ...files({
          exports: { "./backend": { import: "./src/backend/index.ts" } },
          checkstack: { type: "plugin" },
        }),
      }),
    ).toBe("/repo/widget/src/backend/index.ts");
  });

  it("falls back to the directory when there is no package.json", () => {
    expect(
      resolveDevPluginModule({
        pluginDir: "/repo/x",
        exists: () => false,
        readFile: () => "",
      }),
    ).toBe("/repo/x");
  });
});

describe("readPackageName / hasDevBackendPart", () => {
  const withPkg = (pkg: unknown) => ({
    readFile: () => JSON.stringify(pkg),
  });

  it("reads the package name, which decides whether a plugin is first-party", () => {
    expect(
      readPackageName({ packageDir: "/x", ...withPkg({ name: "@checkstack/catalog-backend" }) }),
    ).toBe("@checkstack/catalog-backend");
    expect(readPackageName({ packageDir: "/does/not/exist" })).toBeUndefined();
  });

  it("knows a package without a backend part, so a frontend-only plugin still gets a platform", () => {
    const part = (type: string) =>
      hasDevBackendPart({ pluginDir: "/x", ...withPkg({ checkstack: { type } }) });
    expect(part("backend")).toBe(true);
    expect(part("plugin")).toBe(true);
    expect(part("frontend")).toBe(false);
    expect(part("common")).toBe(false);
    expect(hasDevBackendPart({ pluginDir: "/does/not/exist" })).toBe(true);
  });
});
