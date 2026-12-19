import { describe, expect, it } from "bun:test";
import { prepareExport } from "./export-recording.logic";
import { SAMPLE_STEPS } from "./fixtures";
import { importChromeRecording } from "@checkstack/healthcheck-browser-common";

describe("prepareExport", () => {
  it("writes Chrome Recorder JSON, names the file after the title and lists skipped steps", () => {
    const prepared = prepareExport({ steps: SAMPLE_STEPS, title: "Sign in & open dashboard!" });
    expect(prepared.fileName).toBe("sign-in-open-dashboard.json");
    expect(prepared.warnings.length).toBeGreaterThan(0);
    expect(JSON.parse(prepared.json).title).toBe("Sign in & open dashboard!");
  });

  it("round-trips back through the importer", () => {
    const prepared = prepareExport({ steps: SAMPLE_STEPS.slice(0, 2), title: "t" });
    const back = importChromeRecording({ input: prepared.json });
    expect(back.ok).toBe(true);
    if (back.ok) expect(back.steps.map((step) => step.type)).toEqual(["goto", "fill"]);
  });

  it("falls back to a default file name", () => {
    expect(prepareExport({ steps: SAMPLE_STEPS, title: "!!!" }).fileName).toBe("browser-check.json");
  });
});

describe("export viewport", () => {
  it("writes the check's device as the recording's viewport", () => {
    const phone = JSON.parse(prepareExport({ steps: SAMPLE_STEPS, title: "t", device: "mobile" }).json);
    expect(phone.steps[0]).toMatchObject({ type: "setViewport", width: 390, height: 844, isMobile: true });
    const back = importChromeRecording({ input: JSON.stringify(phone) });
    if (back.ok) expect(back.viewport).toMatchObject({ width: 390, height: 844 });
  });

  it("writes none for an unknown device", () => {
    const none = JSON.parse(prepareExport({ steps: SAMPLE_STEPS, title: "t", device: "fridge" }).json);
    expect(none.steps[0].type).not.toBe("setViewport");
  });
});
