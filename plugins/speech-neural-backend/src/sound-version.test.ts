import { describe, expect, it } from "bun:test";
import { kittenSpec, kokoroGermanSpec, kokoroSpec } from "./models";
import { createOnnxTtsEngine } from "./onnx-tts-engine";

const engineOf = (spec: typeof kokoroSpec) =>
  createOnnxTtsEngine({
    spec,
    files: async () => undefined,
    missingReason: "not installed",
  });

describe("stored audio after an update", () => {
  it("is rendered again for the voices whose phonemes changed", async () => {
    for (const spec of [kokoroSpec, kokoroGermanSpec])
      expect(await engineOf(spec).soundVersion?.()).toBe("2");
  });

  it("is reused for a voice that sounds as before", () => {
    expect(engineOf(kittenSpec).soundVersion).toBeUndefined();
  });
});
