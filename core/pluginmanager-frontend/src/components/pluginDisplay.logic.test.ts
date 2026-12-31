import { describe, expect, it } from "bun:test";
import type {
  CompatibilityIssue,
  InstalledPlugin,
  InstallPreview,
  PluginInstanceState,
} from "@checkstack/pluginmanager-common";
import {
  compatibilityReason,
  installFailure,
  installOutcome,
  installEffect,
  nameList,
  pluginProblems,
  pluginStatus,
  removablePackage,
  whatItBrings,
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
  installedByYou: true,
  packages,
});

describe("plugin feature display", () => {
  it("removes through the primary uninstallable package", () => {
    const primary = pkg({ name: "@acme/p", isUninstallable: true, isPrimary: true });
    const sibling = pkg({ name: "@acme/s", isUninstallable: true, isPrimary: false });
    expect(removablePackage(feature([sibling, primary]))).toBe(primary);
    expect(removablePackage(feature([pkg({})]))).toBeUndefined();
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

  it("says why in words, and names a failure once for all servers that share it", () => {
    const failure = { status: "failed", error: "init failed [CSP109]", code: "CSP109" } as const;
    const all = [state(failure), state({ ...failure, instanceId: "b" })];
    expect(pluginProblems(feature([pkg({ instances: all })]))).toEqual([
      {
        tone: "danger",
        headline: "Not running",
        reason: "It reported an error when it started.",
        report: failure.error,
        code: "CSP109",
      },
    ]);
    const some = [state(failure), state({ instanceId: "b" })];
    expect(pluginProblems(feature([pkg({ instances: some })]))[0]?.headline).toBe(
      "Not running (1 of 2 servers)",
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
      ["Version 1.1.0 did not start, 1.0.0 is still running", undefined],
      ["Running, with a warning", "CSP115"],
    ]);
  });
});

describe("pluginStatus", () => {
  const word = (instances: PluginInstanceState[]) =>
    pluginStatus(feature([pkg({ instances })])).word;

  it("never says Running while a server does not run it", () => {
    const failed = state({ status: "failed" });
    expect(word([state()])).toBe("Running");
    expect(word([failed])).toBe("Not running");
    expect(word([state(), failed])).toBe("Partly running");
    expect(word([state({ status: "failed", runningVersion: "1.0.0" })])).toBe(
      "Old version running",
    );
    expect(word([state({ warnings: ["x"] })])).toBe("Warning");
    expect(word([])).toBe("Not reported yet");
  });
});

describe("install texts", () => {
  const preview = (change: InstallPreview["change"]) =>
    ({
      change,
      installedVersion: "1.0.0",
      primary: { name: "@acme/x", version: "1.1.0" },
    }) as InstallPreview;

  it("says what happens to the version that is there, and that no restart is needed", () => {
    const texts = (["install", "upgrade", "downgrade", "reinstall"] as const).map((change) =>
      installEffect({ preview: preview(change) }),
    );
    expect(texts).toEqual([
      "Version 1.1.0 is installed and starts right away. No restart is needed.",
      "Version 1.1.0 replaces 1.0.0. No restart is needed, and its data is kept.",
      "Version 1.1.0 replaces 1.0.0. No restart is needed, and its data is kept.",
      "Version 1.1.0 is installed again. No restart is needed, and its data is kept.",
    ]);
  });

  it("says where the parts of a plugin run", () => {
    const brings = (...types: string[]) =>
      whatItBrings({
        preview: {
          packages: types.map((type) => ({ checkstack: { type } })),
        } as Pick<InstallPreview, "packages">,
      });
    expect(brings("backend", "common")).toBe("A part that runs on your servers");
    expect(brings("plugin")).toBe(
      "A part that runs on your servers and a part that runs in the browser",
    );
  });

  it("calls an install complete only when every server runs it", () => {
    const outcome = (instances: PluginInstanceState[], pendingInstances = 0) =>
      installOutcome({
        title: "Feeds",
        change: "upgrade",
        version: "1.1.0",
        instances,
        pendingInstances,
      });
    expect(outcome([state(), state()])).toEqual({
      complete: true,
      text: "Feeds upgraded to 1.1.0.",
    });
    expect(outcome([state(), state({ status: "failed" })], 1)).toEqual({
      complete: false,
      text: "Feeds upgraded to 1.1.0, but it did not start on 1 of 3 servers and 1 of 3 servers did not answer yet. See the list of plugins.",
    });
  });

  it("keeps the server's report of a failed install behind the words", () => {
    const failure = installFailure({
      title: "Feeds",
      preview: preview("install"),
      message: "Plugin '@acme/x' failed [CSP109]",
    });
    expect(`${failure.headline} ${failure.reason}`).not.toContain("@acme");
    expect(failure).toMatchObject({
      headline: "Feeds could not be installed",
      report: "Plugin '@acme/x' failed [CSP109]",
      code: "CSP109",
    });
  });

  it("joins names like a sentence", () => {
    expect(nameList({ names: ["A"] })).toBe("A");
    expect(nameList({ names: ["A", "B", "C"] })).toBe("A, B and C");
  });
});

describe("compatibilityReason", () => {
  const titles = { "@acme/feeds": "Feeds", "@acme/base": "Base" };
  const issue = (over: Partial<CompatibilityIssue>): CompatibilityIssue => ({
    pluginName: "@acme/feeds",
    kind: "platform-version-mismatch",
    code: "CSP707",
    dependency: "checkstack",
    declared: "^2.0.0",
    actual: "1.0.0",
    message: "Plugin '@acme/feeds' ...",
    ...over,
  });

  it("gives every kind a reason with names instead of packages", () => {
    const cases: Array<[Partial<CompatibilityIssue>, string]> = [
      [{}, "It needs Checkstack 2.0.0 or a later 2.x version, and this is 1.0.0."],
      [{ declared: "(none)" }, "It does not say that it works with Checkstack 1.0.0."],
      [{ code: "CSP708" }, "It is made for a newer version of Checkstack."],
      [{ kind: "version-mismatch", dependency: "zod" }, "It is made for another version of Checkstack."],
      [{ kind: "missing-dependency", dependency: "@acme/base" }, "It needs Base, which is not here."],
      [{ kind: "plugin-id-taken", actual: undefined }, "Its internal name belongs to a plugin that is part of Checkstack."],
      [{ kind: "plugin-id-taken", actual: "@acme/base" }, "Its internal name is already used by Base."],
      [{ kind: "remote-name-collision", actual: "@acme/base" }, "Its internal name is already used by Base."],
    ];
    for (const [over, start] of cases) {
      const reason = compatibilityReason({ issue: issue(over), titles });
      expect(reason).toStartWith(start);
      expect(reason).not.toContain("@acme/");
    }
  });
});
