import { describe, expect, it } from "bun:test";
import { staticRead } from "@checkstack/frontend-api";
import {
  ANOMALY_DEFAULTS_PART_ID,
  anomalyExceptionsPartId,
  exceptionsFormValues,
  exceptionsToStore,
  loadedExceptionSettings,
  saveAnomalySettingsPart,
} from "./anomalyEditorPart.logic";

describe("loadedExceptionSettings", () => {
  const template = { enabled: true, baselineWindow: "14d", notify: true, fieldOverrides: {} };

  it("is loaded when the system has no exceptions (the endpoint answers null)", () => {
    expect(
      loadedExceptionSettings({
        assignment: staticRead({ state: "ready", data: null }),
        template: staticRead({ state: "ready", data: { data: template } }),
      }),
    ).toEqual({ assignment: null, template });
  });

  it("is loaded when neither is stored", () => {
    expect(
      loadedExceptionSettings({
        assignment: staticRead({ state: "ready", data: null }),
        template: staticRead({ state: "ready", data: null }),
      }),
    ).toEqual({ assignment: null, template: null });
  });

  it("waits for both queries", () => {
    expect(
      loadedExceptionSettings({
        assignment: staticRead({ state: "loading" }),
        template: staticRead({ state: "ready", data: { data: template } }),
      }),
    ).toBeUndefined();
  });

  it("is not loaded when a read failed (the form must not seed from nothing)", () => {
    expect(
      loadedExceptionSettings({
        assignment: staticRead({ state: "error", error: new Error("boom") }),
        template: staticRead({ state: "ready", data: { data: template } }),
      }),
    ).toBeUndefined();
  });
});

describe("exceptionsFormValues", () => {
  const template = { enabled: false, baselineWindow: "14d", notify: false, fieldOverrides: {} };

  it("shows the check's defaults when the system has no exceptions", () => {
    expect(exceptionsFormValues({ assignment: null, template })).toEqual({
      enabled: false,
      baselineWindow: "14d",
      notify: false,
      fieldOverrides: {},
    });
  });

  it("lets a value the system overrides win, field by field", () => {
    expect(
      exceptionsFormValues({ assignment: { baselineWindow: "3d" }, template }),
    ).toEqual({ enabled: false, baselineWindow: "3d", notify: false, fieldOverrides: {} });
  });

  it("falls back to the platform defaults with neither", () => {
    expect(exceptionsFormValues({ assignment: undefined, template: undefined })).toEqual({
      enabled: true,
      baselineWindow: "7d",
      notify: true,
      fieldOverrides: {},
    });
  });
});

describe("saveAnomalySettingsPart", () => {
  it("persists the validated value", async () => {
    const persisted: unknown[] = [];
    let invalid = false;
    await saveAnomalySettingsPart({
      check: { ok: true, value: { enabled: false } },
      onInvalid: () => {
        invalid = true;
      },
      persist: async (value) => {
        persisted.push(value);
      },
    });
    expect(persisted).toEqual([{ enabled: false }]);
    expect(invalid).toBe(false);
  });

  it("shows the problems and fails the part with the error line when invalid", async () => {
    let invalid = false;
    let persisted = false;
    const result = saveAnomalySettingsPart({
      check: {
        ok: false,
        fieldErrors: { latencyMs: { sensitivity: "Too low" } },
        formError: "Fix the highlighted field (latencyMs).",
      },
      onInvalid: () => {
        invalid = true;
      },
      persist: async () => {
        persisted = true;
      },
    });
    await expect(result).rejects.toThrow("Fix the highlighted field (latencyMs).");
    expect(invalid).toBe(true);
    expect(persisted).toBe(false);
  });

  it("propagates a failed write so the page offers Retry", async () => {
    await expect(
      saveAnomalySettingsPart({
        check: { ok: true, value: {} },
        onInvalid: () => {},
        persist: () => Promise.reject(new Error("Forbidden")),
      }),
    ).rejects.toThrow("Forbidden");
  });
});

describe("part ids", () => {
  it("are stable and unique per system", () => {
    expect(ANOMALY_DEFAULTS_PART_ID).toBe("anomaly.defaults");
    expect(anomalyExceptionsPartId({ systemId: "s1" })).not.toBe(
      anomalyExceptionsPartId({ systemId: "s2" }),
    );
  });
});

describe("exceptionsToStore", () => {
  const check = { enabled: true, baselineWindow: "7d", notify: true, fieldOverrides: {} };

  it("stores only what differs from the check", () => {
    const seeded = exceptionsFormValues({ assignment: undefined, template: check });
    const fieldOverrides = { latencyMs: { sensitivity: "high" as const } };
    expect(exceptionsToStore({ values: { ...seeded, fieldOverrides }, template: check })).toEqual({
      fieldOverrides,
    });
    expect(exceptionsToStore({ values: { ...seeded, notify: false }, template: check })).toEqual({
      notify: false,
    });
  });

  it("goes back to following the check when set to the check's value", () => {
    expect(
      exceptionsToStore({
        values: exceptionsFormValues({ assignment: undefined, template: check }),
        template: check,
      }),
    ).toEqual({});
  });
});
