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
