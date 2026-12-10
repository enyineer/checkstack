import { describe, expect, it } from "bun:test";
import { findPackageRoot } from "./dev-plugin-paths";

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
