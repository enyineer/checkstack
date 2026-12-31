import { describe, expect, it } from "bun:test";
import type { Screenshot, ScreenshotOmission, StepResult } from "../protocol";
import { selectScreenshots } from "./select-screenshots";

const shot = ({ stepId, byteLength }: { stepId: string; byteLength: number }): Screenshot => ({
  stepId,
  mimeType: "image/jpeg",
  base64: "AAAA",
  byteLength,
  width: 10,
  height: 10,
  maskedElements: 0,
});
const step = ({ id, status = "passed" }: { id: string; status?: StepResult["status"] }): StepResult => ({
  id,
  type: "click",
  status,
  durationMs: 1,
  attempts: 1,
});
const base = { explicit: new Set<string>(), maxBytesTotal: 1000, maxCount: 40 };

describe("selectScreenshots", () => {
  it("keeps every captured screenshot in flow order when they fit", () => {
    const results = [step({ id: "a" }), step({ id: "b" }), step({ id: "c" })];
    const captured = new Map(results.map((r) => [r.id, shot({ stepId: r.id, byteLength: 100 })]));
    const { screenshots, omitted } = selectScreenshots({
      ...base,
      captured,
      omissions: new Map(),
      results,
      mode: "all",
    });
    expect(screenshots.map((s) => s.stepId)).toEqual(["a", "b", "c"]);
    expect(omitted.size).toBe(0);
  });

  it("records a capture omission against its step", () => {
    const results = [step({ id: "a" }), step({ id: "b" })];
    const omission: ScreenshotOmission = { reason: "too-large", message: "larger than the 180 KB limit" };
    const { screenshots, omitted } = selectScreenshots({
      ...base,
      captured: new Map([["a", shot({ stepId: "a", byteLength: 10 })]]),
      omissions: new Map([["b", omission]]),
      results,
      mode: "all",
    });
    expect(screenshots.map((s) => s.stepId)).toEqual(["a"]);
    expect(omitted.get("b")).toEqual(omission);
  });

  it("records over-run-budget for what the byte budget cannot hold (the last page is kept first), never drops it silently", () => {
    const results = [step({ id: "a" }), step({ id: "b" }), step({ id: "c" })];
    const captured = new Map(results.map((r) => [r.id, shot({ stepId: r.id, byteLength: 400 })]));
    const { screenshots, omitted } = selectScreenshots({
      ...base,
      captured,
      omissions: new Map(),
      results,
      mode: "all",
    });
    expect(screenshots).toHaveLength(2);
    expect([...omitted.entries()].map(([id, o]) => [id, o.reason])).toEqual([["b", "over-run-budget"]]);
    expect(screenshots.length + omitted.size).toBe(results.length);
  });

  it("records over-run-budget past the count cap", () => {
    const results = [step({ id: "a" }), step({ id: "b" }), step({ id: "c" })];
    const captured = new Map(results.map((r) => [r.id, shot({ stepId: r.id, byteLength: 1 })]));
    const { screenshots, omitted } = selectScreenshots({
      ...base,
      maxCount: 2,
      captured,
      omissions: new Map(),
      results,
      mode: "all",
    });
    expect(screenshots).toHaveLength(2);
    expect(omitted.get("b")?.reason).toBe("over-run-budget");
  });

  it("spends the budget on the failed step first, then the last page", () => {
    const results = [step({ id: "a" }), step({ id: "b", status: "failed" }), step({ id: "c", status: "skipped" })];
    const captured = new Map([
      ["a", shot({ stepId: "a", byteLength: 600 })],
      ["b", shot({ stepId: "b", byteLength: 600 })],
    ]);
    const { screenshots, omitted } = selectScreenshots({
      ...base,
      captured,
      omissions: new Map(),
      results,
      mode: "failure",
    });
    expect(screenshots.map((s) => s.stepId)).toEqual(["b"]);
    expect(omitted.get("a")?.reason).toBe("over-run-budget");
  });

  it("wants nothing in failure mode of a passing flow except the last page, and nothing when off", () => {
    const results = [step({ id: "a" }), step({ id: "b" })];
    const captured = new Map(results.map((r) => [r.id, shot({ stepId: r.id, byteLength: 10 })]));
    const failureMode = selectScreenshots({ ...base, captured, omissions: new Map(), results, mode: "failure" });
    expect(failureMode.screenshots.map((s) => s.stepId)).toEqual(["b"]);
    const off = selectScreenshots({ ...base, captured, omissions: new Map(), results, mode: "off" });
    expect(off.screenshots).toEqual([]);
    expect(off.omitted.size).toBe(0);
  });
});
