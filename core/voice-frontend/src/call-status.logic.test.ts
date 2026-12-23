import { describe, expect, test } from "bun:test";
import { CALL_STATUSES } from "@checkstack/voice-common";
import { callStatusLabel, callTimelineLabel } from "./call-status.logic";

describe("call status words", () => {
  test("no status reads as its stored value", () => {
    for (const status of CALL_STATUSES) {
      expect(callStatusLabel({ status })).toMatch(/^[A-Z][^_]*$/);
      expect(callTimelineLabel({ status })).toBe(callStatusLabel({ status }));
    }
    expect(callStatusLabel({ status: "no_answer" })).toBe("No answer");
  });

  test("the timeline also knows its events, and keeps an unknown one", () => {
    expect(callTimelineLabel({ status: "digits" })).toBe("Keys pressed");
    expect(callTimelineLabel({ status: "timeout" })).toBe("No answer to the question");
    expect(callTimelineLabel({ status: "carrier-x" })).toBe("carrier-x");
  });
});
