import { describe, expect, it } from "bun:test";
import type { BackendConfigDto } from "@checkstack/secrets-common";
import {
  backendEditorSeed,
  backendIcon,
  backendSaveBar,
  backendSetupDirty,
  backendTestResult,
  backendTypeOptions,
  sameValues,
  shouldSendConfig,
  storageStripAction,
  switchIssues,
  switchPlan,
} from "./backendSetup.logic";

const config: BackendConfigDto = {
  activeBackend: "local",
  writable: true,
  backends: [
    { id: "local", label: "Local encrypted store", writable: true, configured: true },
    {
      id: "external",
      label: "External store",
      description: "A shared secret store.",
      writable: false,
      configured: true,
      configSchema: { type: "object", properties: {} },
    },
    {
      id: "fresh",
      label: "Fresh store",
      writable: true,
      configured: false,
      configSchema: { type: "object", properties: {} },
    },
  ],
  configs: {
    external: { values: { address: "https://x.example" }, storedSecretFields: ["credential"] },
  },
};

describe("backendEditorSeed", () => {
  it("seeds a configurable backend from its stored values and kept secrets", () => {
    expect(backendEditorSeed({ config, backendId: "external" })).toEqual({
      backend: config.backends[1],
      values: { address: "https://x.example" },
      keptSecrets: ["credential"],
    });
  });

  it("seeds a backend with nothing stored empty", () => {
    expect(backendEditorSeed({ config, backendId: "local" })).toEqual({
      backend: config.backends[0],
      values: {},
      keptSecrets: [],
    });
  });
});

describe("backendTypeOptions", () => {
  it("badges only the active backend and says how values are managed", () => {
    const options = backendTypeOptions({ config });
    expect(options.map((option) => option.badge)).toEqual(["Active", undefined, undefined]);
    expect(options[0]?.description).toBe("Values are added and rotated here.");
    expect(options[1]?.description).toBe(
      "A shared secret store. Values are managed in the external store; only names are listed here.",
    );
    expect(options.map((option) => option.icon)).toEqual(["HardDrive", "Cloud", "Cloud"]);
  });

  it("picks the icon from whether the backend has a connection", () => {
    expect(backendIcon({ backend: undefined })).toBe("HardDrive");
  });
});

describe("shouldSendConfig", () => {
  const [local, external, fresh] = config.backends;
  it("never sends a config for a backend with nothing to configure", () => {
    expect(shouldSendConfig({ backend: local, dirty: true })).toBe(false);
    expect(shouldSendConfig({ backend: undefined, dirty: true })).toBe(false);
  });
  it("sends an edited form, and a form that was never saved", () => {
    expect(shouldSendConfig({ backend: external, dirty: true })).toBe(true);
    expect(shouldSendConfig({ backend: fresh, dirty: false })).toBe(true);
  });
  it("sends nothing for an untouched, already configured backend", () => {
    expect(shouldSendConfig({ backend: external, dirty: false })).toBe(false);
  });
});

describe("sameValues / backendSetupDirty", () => {
  it("ignores key order and undefined keys", () => {
    expect(sameValues({ a: { x: 1, y: [1, 2] }, b: { y: [1, 2], x: 1, z: undefined } })).toBe(true);
    expect(sameValues({ a: { x: 1 }, b: { x: 2 } })).toBe(false);
    expect(sameValues({ a: [1], b: { 0: 1 } })).toBe(false);
  });

  it("is clean for the active backend with its seed, dirty for a switch or an edit", () => {
    const initial = { address: "a" };
    const base = { activeBackend: "external", initial };
    expect(backendSetupDirty({ ...base, typeId: "external", value: { address: "a" } })).toBe(false);
    expect(backendSetupDirty({ ...base, typeId: "external", value: { address: "b" } })).toBe(true);
    expect(backendSetupDirty({ ...base, typeId: "local", value: {} })).toBe(true);
  });
});

describe("switchPlan", () => {
  it("has nothing to explain for the active backend", () => {
    const plan = switchPlan({ config, targetId: "local" });
    expect(plan.switching).toBe(false);
    expect(plan.paragraphs).toEqual([]);
  });

  it("explains a switch to a read-through backend: not copied, resolved there, names only", () => {
    const plan = switchPlan({ config, targetId: "external", secretCount: 12 });
    expect(plan.switching).toBe(true);
    expect(plan.fromLabel).toBe("Local encrypted store");
    expect(plan.paragraphs[0]).toContain("not copied");
    expect(plan.paragraphs[0]).toContain("Your 12 secrets stay in Local encrypted store");
    expect(plan.paragraphs[0]).toContain("resolves in External store");
    expect(plan.paragraphs[1]).toContain("read-through");
    expect(plan.paragraphs[2]).toContain("Switching back");
    expect(plan.confirmLabel).toContain("External store");
  });

  it("tells the admin to add secrets again when the target is writable", () => {
    const plan = switchPlan({ config, targetId: "fresh", secretCount: 1 });
    expect(plan.paragraphs[0]).toContain("Your 1 secret stays in");
    expect(plan.paragraphs[1]).toContain("Add the secrets you still need");
  });

  it("stays generic when the secret count is unknown", () => {
    expect(switchPlan({ config, targetId: "fresh" }).paragraphs[0]).toStartWith("Secrets are not copied");
    expect(switchPlan({ config, targetId: "fresh" }).paragraphs[0]).toContain("Secrets stay in");
  });
});

describe("switchIssues", () => {
  const switching = switchPlan({ config, targetId: "external" });
  it("blocks the save until a switch is confirmed", () => {
    expect(switchIssues({ plan: switching, confirmed: false })).toEqual([
      { section: "switch", anchor: "sb-switch-confirm", message: "Confirm the switch" },
    ]);
    expect(switchIssues({ plan: switching, confirmed: true })).toEqual([]);
  });
  it("never blocks when not switching", () => {
    expect(switchIssues({ plan: switchPlan({ config, targetId: "local" }), confirmed: false })).toEqual([]);
  });
});

describe("backendTestResult", () => {
  it("maps ok and message, adding the measured time when there is one", () => {
    expect(backendTestResult({ result: { ok: true, message: "Connected." }, durationMs: 120 })).toEqual({
      ok: true,
      message: "Connected.",
      durationMs: 120,
    });
    expect(backendTestResult({ result: { ok: false, message: "Denied." } })).toEqual({
      ok: false,
      message: "Denied.",
    });
  });
});

describe("backendSaveBar", () => {
  const stay = switchPlan({ config, targetId: "local" });
  const go = switchPlan({ config, targetId: "external" });

  it("says Not tested yet for an untested draft", () => {
    expect(backendSaveBar({ plan: go, activeLabel: "External store", tested: undefined })).toEqual({
      summary: [
        "Switches the active backend from Local encrypted store to External store. Not tested yet.",
      ],
    });
  });

  it("says the test passed", () => {
    const bar = backendSaveBar({
      plan: stay,
      activeLabel: "Local encrypted store",
      tested: { ok: true, message: "ok" },
    });
    expect(bar.summary).toEqual(["Saves the settings of Local encrypted store. The test passed."]);
    expect(bar.warning).toBeUndefined();
  });

  it("warns about a failed test without blocking", () => {
    const bar = backendSaveBar({
      plan: go,
      activeLabel: "External store",
      tested: { ok: false, message: "Permission denied." },
    });
    expect(bar.warning).toContain("Permission denied.");
    expect(bar.warning).toContain("You can still save");
  });
});

describe("storageStripAction", () => {
  it("offers Edit settings for a configurable active backend, Change backend otherwise", () => {
    expect(storageStripAction({ config })).toBe("Change backend");
    expect(storageStripAction({ config: { ...config, activeBackend: "external" } })).toBe("Edit settings");
    expect(storageStripAction({ config: undefined })).toBe("Change backend");
  });
});
