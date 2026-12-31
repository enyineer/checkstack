import { describe, expect, it } from "bun:test";
import { prepareSpeechText } from "./speech-text";

describe("prepareSpeechText", () => {
  it("drops control characters, collapses whitespace and bounds the length", () => {
    expect(prepareSpeechText({ text: "  Hello\u0000\n\tworld  " })).toBe(
      "Hello world",
    );
    expect(prepareSpeechText({ text: "x".repeat(2000) })).toHaveLength(1000);
  });
  it("refuses an empty prompt", () => {
    expect(() => prepareSpeechText({ text: " \n " })).toThrow(
      "There is nothing to say",
    );
  });
  it("keeps a leading dash as text (the engine passes it after `--` or `-t`)", () => {
    expect(prepareSpeechText({ text: "-rf now" })).toBe("-rf now");
  });
});
