import { describe, expect, it } from "bun:test";
import { explain, explanationToString, joinExplanation } from "./explanation-text";

const at = new Date("2026-12-22T14:44:00Z");
const formatTime = (time: Date) => `<${time.toISOString()}>`;

describe("explanation text", () => {
  it("is a plain string when it holds no moment", () => {
    expect(explain`Tried ${3} times.`).toBe("Tried 3 times.");
    expect(joinExplanation(["One.", undefined, "", "Two."])).toBe("One. Two.");
    expect(joinExplanation([undefined])).toBeUndefined();
  });

  it("keeps a moment as data, so the reader's browser writes it", () => {
    const text = explain`Checked at ${at}.`;
    expect(text).toEqual(["Checked at ", { time: at }, "."]);
    expect(joinExplanation([text, "Done."])).toEqual(["Checked at ", { time: at }, ". Done."]);
    expect(explanationToString({ text, formatTime })).toBe("Checked at <2026-12-22T14:44:00.000Z>.");
  });
});
