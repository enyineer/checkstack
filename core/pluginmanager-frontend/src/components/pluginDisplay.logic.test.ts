import { describe, expect, it } from "bun:test";
import type {
  InstalledPlugin,
  InstallPreview,
  PluginInstanceState,
} from "@checkstack/pluginmanager-common";
import {
  anyAction,
  installOutcome,
  installEffect,
  isInstalledByYou,
  originOf,
  pluginProblems,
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
  instances: [],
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

const state = (over: Partial<PluginInstanceState> = {}): PluginInstanceState => ({
  instanceId: "a",
  hostname: "pod-a",
  status: "running",
  version: "1.1.0",
  runningVersion: null,
  code: null,
  error: null,
  warnings: [],
  ...over,
});

describe("pluginProblems", () => {
  it("is empty for a running plugin", () => {
    expect(pluginProblems(feature([pkg({ instances: [state()] })]))).toEqual([]);
  });

  it("names a failure once for all instances that share it", () => {
    const failure = { status: "failed", error: "init failed [CSP109]", code: "CSP109" } as const;
    const all = [state(failure), state({ ...failure, instanceId: "b" })];
    expect(pluginProblems(feature([pkg({ instances: all })]))).toEqual([
      { tone: "danger", headline: "Not running", message: failure.error, code: "CSP109" },
    ]);
    const some = [state(failure), state({ instanceId: "b" })];
    expect(pluginProblems(feature([pkg({ instances: some })]))[0]?.headline).toBe(
      "Not running (1 of 2 instances)",
    );
  });

  it("says which version still runs, and links a warning to its rule", () => {
    const problems = pluginProblems(
      feature([
        pkg({
          instances: [
            state({ status: "failed", runningVersion: "1.0.0", warnings: ["edited [CSP115]"] }),
          ],
        }),
      ]),
    );
    expect(problems.map(({ headline, code }) => [headline, code])).toEqual([
      ["Still running 1.0.0: 1.1.0 did not start", undefined],
      ["Runs with a warning", "CSP115"],
    ]);
  });
});

describe("install texts", () => {
  const preview = (change: InstallPreview["change"]) =>
    ({
      change,
      installedVersion: "1.0.0",
      primary: { name: "@acme/x", version: "1.1.0" },
    }) as InstallPreview;

  it("names an upgrade and a downgrade with both versions", () => {
    expect(installEffect({ preview: preview("install") })).toBe("Version 1.1.0 is installed.");
    expect(installEffect({ preview: preview("upgrade") })).toBe("Version 1.1.0 replaces 1.0.0.");
    expect(installEffect({ preview: preview("downgrade") })).toBe("Version 1.1.0 replaces 1.0.0.");
    expect(installEffect({ preview: preview("reinstall") })).toBe("Version 1.1.0 is installed again.");
  });

  it("calls an install complete only when every instance runs it", () => {
    const outcome = (instances: PluginInstanceState[], pendingInstances = 0) =>
      installOutcome({ change: "upgrade", version: "1.1.0", instances, pendingInstances });
    expect(outcome([state(), state()])).toEqual({ complete: true, text: "Upgraded to 1.1.0." });
    expect(outcome([state(), state({ status: "failed" })], 1)).toEqual({
      complete: false,
      text: "Upgraded to 1.1.0, but 1 of 3 instances could not start it and 1 of 3 instances did not report yet. See the plugin list.",
    });
  });
});
