import { describe, it, expect } from "bun:test";
import {
  frontendSignalForHook,
  hasFrontendRemote,
  planFrontendSignals,
  type PluginPackageRow,
} from "./frontend-lifecycle-signals";

// A single-package plugin: no `-frontend` suffix anywhere in its name.
const single: PluginPackageRow[] = [
  { name: "@acme/widget", type: "plugin", isUninstallable: true },
];
// A three-package bundle installed together.
const bundle: PluginPackageRow[] = [
  { name: "@acme/widget-common", type: "common", isUninstallable: true },
  { name: "@acme/widget-backend", type: "backend", isUninstallable: true },
  { name: "@acme/widget-frontend", type: "frontend", isUninstallable: true },
];
const backendOnly: PluginPackageRow[] = [
  { name: "@acme/jobs-common", type: "common", isUninstallable: true },
  { name: "@acme/jobs-backend", type: "backend", isUninstallable: true },
];

describe("hasFrontendRemote", () => {
  it("is true for runtime frontend and single-package plugin rows", () => {
    expect(hasFrontendRemote({ row: single[0] })).toBe(true);
    expect(hasFrontendRemote({ row: bundle[2] })).toBe(true);
  });

  it("is false for backend and common packages", () => {
    expect(hasFrontendRemote({ row: bundle[0] })).toBe(false);
    expect(hasFrontendRemote({ row: bundle[1] })).toBe(false);
  });

  it("is false for monorepo-local plugins, whose frontend is bundled", () => {
    expect(
      hasFrontendRemote({
        row: { type: "plugin", isUninstallable: false },
      }),
    ).toBe(false);
  });

  it("does not depend on the package name", () => {
    // A frontend package that does not end in `-frontend` still counts, and a
    // backend package that does not either way.
    expect(
      hasFrontendRemote({ row: { type: "frontend", isUninstallable: true } }),
    ).toBe(true);
  });
});

describe("planFrontendSignals", () => {
  for (const kind of ["installed", "deregistered"] as const) {
    it(`${kind}: a single-package plugin signals its own package`, () => {
      expect(planFrontendSignals({ kind, packages: single })).toEqual([
        { kind, packageName: "@acme/widget" },
      ]);
    });

    it(`${kind}: a bundle signals only the frontend package, by package name`, () => {
      expect(planFrontendSignals({ kind, packages: bundle })).toEqual([
        { kind, packageName: "@acme/widget-frontend" },
      ]);
    });

    it(`${kind}: a backend-only plugin signals nothing`, () => {
      expect(planFrontendSignals({ kind, packages: backendOnly })).toEqual([]);
    });
  }
});

describe("frontendSignalForHook", () => {
  it("maps a flagged hook payload to the package-name signal", () => {
    expect(
      frontendSignalForHook({
        kind: "installed",
        packageName: "@acme/widget",
        hasFrontendRemote: true,
      }),
    ).toEqual({ kind: "installed", packageName: "@acme/widget" });
  });

  it("ignores unflagged or unknown payloads", () => {
    expect(
      frontendSignalForHook({
        kind: "deregistered",
        packageName: "@acme/widget-backend",
        hasFrontendRemote: false,
      }),
    ).toBeUndefined();
    expect(
      frontendSignalForHook({ kind: "installed", packageName: "x" }),
    ).toBeUndefined();
  });
});
