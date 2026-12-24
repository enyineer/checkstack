import { describe, expect, test } from "bun:test";
import { CALL_OUTCOMES, CALL_STATUSES } from "@checkstack/voice-common";
import {
  callOutcomeText,
  callStatusLabel,
  callTimelineText,
} from "./call-status.logic";

describe("call status words", () => {
  test("no status reads as its stored value", () => {
    for (const status of CALL_STATUSES) {
      expect(callStatusLabel({ status })).toMatch(/^[A-Z][^_]*$/);
      expect(callTimelineText({ entry: { status } })).toBe(
        callStatusLabel({ status }),
      );
    }
    expect(callStatusLabel({ status: "no_answer" })).toBe("No answer");
  });

  test("an outcome is a sentence, in the timeline too", () => {
    for (const outcome of CALL_OUTCOMES) {
      expect(callOutcomeText({ outcome })).toMatch(/^The /);
      expect(
        callTimelineText({ entry: { status: "outcome", detail: outcome } }),
      ).toBe(callOutcomeText({ outcome }));
    }
  });

  test("the timeline spells out the stored codes, and keeps an unknown one", () => {
    const text = (status: string, detail?: string) =>
      callTimelineText({ entry: { status, detail } });
    expect(text("digits", "key 1")).toBe("Key pressed: 1");
    expect(text("timeout", "no answer to the prompt")).toBe(
      "No answer to the question",
    );
    expect(text("speech", 'heard "yes"')).toBe('Heard "yes"');
    expect(text("acknowledgement", "already-done: Somebody took it.")).toBe(
      "Acknowledgement: Somebody took it.",
    );
    expect(text("failed", "The line is dead")).toBe("Failed (The line is dead)");
    expect(text("carrier-x")).toBe("carrier-x");
  });
});
