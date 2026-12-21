import { describe, expect, it } from "bun:test";
import type { InstalledPlugin } from "@checkstack/pluginmanager-common";
import {
  anyAction,
  isInstalledByYou,
  originOf,
  removablePackage,
} from "./pluginDisplay.logic";

const pkg = (over: Partial<InstalledPlugin>): InstalledPlugin => ({
  name: "@checkstack/x-backend",
  version: "1.0.0",
  type: "backend",
  enabled: true,
  isUninstallable: false,
  isPrimary: true,
  bundleId: null,
  source: null,
  ...over,
});

const feature = (packages: InstalledPlugin[]) => ({
  pluginId: "x",
  title: "X",
  version: "1.0.0",
  packages,
});

describe("plugin feature display", () => {
  it("calls a bundled feature Built in and a runtime one Installed by you", () => {
    expect(originOf(feature([pkg({})]))).toBe("Built in");
    expect(originOf(feature([pkg({ isUninstallable: true })]))).toBe("Installed by you");
    expect(isInstalledByYou(feature([pkg({})]))).toBe(false);
  });

  it("removes through the primary uninstallable package", () => {
    const primary = pkg({ name: "@acme/p", isUninstallable: true, isPrimary: true });
    const sibling = pkg({ name: "@acme/s", isUninstallable: true, isPrimary: false });
    expect(removablePackage(feature([sibling, primary]))).toBe(primary);
    expect(removablePackage(feature([pkg({})]))).toBeUndefined();
  });

  it("hides the Actions column when no row has an action", () => {
    expect(anyAction([feature([pkg({})])])).toBe(false);
    expect(anyAction([feature([pkg({ isUninstallable: true })])])).toBe(true);
  });
});
