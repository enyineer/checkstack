import { describe, expect, it } from "bun:test";
import { composeSystemPrompt, respondSystemPrompt } from "./call-assistant";
import { parseDecision, toSpokenText } from "./spoken-text";

describe("toSpokenText", () => {
  it("strips markup, links, ids, timestamps and long digit runs", () => {
    expect(
      toSpokenText({
        text: "## Alert\n- **Checkout** down since 2026-12-17T10:00:00+01:00, ticket 1234567890123, `code` see https://a.example/x",
        maxWords: 50,
      }),
    ).toBe("Alert - Checkout down since, ticket, code see");
  });

  it("says percentages and ampersands in words", () => {
    expect(toSpokenText({ text: "CPU 95% & memory 80 %", maxWords: 50 })).toBe(
      "CPU 95 percent and memory 80 percent",
    );
  });

  it("cuts at the word limit and returns empty for nothing speakable or a secret", () => {
    expect(toSpokenText({ text: "one two three four five", maxWords: 3 })).toBe(
      "one two three",
    );
    expect(toSpokenText({ text: " \n\t ", maxWords: 3 })).toBe("");
    expect(
      toSpokenText({
        text: "token sk-abcdefghijklmnopqrstuvwxyz0123456789",
        maxWords: 10,
      }),
    ).toBe("");
    expect(
      toSpokenText({
        text: "Authorization: Bearer abcdefghijklmnop12345",
        maxWords: 10,
      }),
    ).toBe("");
  });
});

describe("parseDecision", () => {
  it("reads the last non-empty line as the decision", () => {
    expect(
      parseDecision({ text: "thinking...\nACTION Acknowledge\n" }),
    ).toEqual({ kind: "action", action: "acknowledge" });
    expect(parseDecision({ text: "SAY the checkout is down" })).toEqual({
      kind: "speak",
      text: "the checkout is down",
    });
    expect(parseDecision({ text: "NONE" })).toEqual({ kind: "none" });
  });

  it("is not fooled by a decision that is not the final line, prose, or malformed lines", () => {
    expect(
      parseDecision({
        text: "ACTION acknowledge\nbut actually I changed my mind",
      }),
    ).toEqual({ kind: "none" });
    expect(parseDecision({ text: "ACTION" })).toEqual({ kind: "none" });
    expect(parseDecision({ text: "ACTION ack now" })).toEqual({ kind: "none" });
    expect(parseDecision({ text: "" })).toEqual({ kind: "none" });
  });
});

describe("toSpokenText in German", () => {
  it("reads symbols in the language of the call", () => {
    expect(
      toSpokenText({ text: "CPU 90% & Disk", maxWords: 20, locale: "de" }),
    ).toBe("CPU 90 Prozent und Disk");
  });
});

describe("the call assistant's prompts", () => {
  it("tell the model the language of the call, politely in German", () => {
    for (const system of [
      composeSystemPrompt({ instruction: "x", maxWords: 10, locale: "de" }),
      respondSystemPrompt({
        allowedActions: ["acknowledge"],
        maxWords: 10,
        locale: "de",
        prompt: "?",
      }),
    ]) {
      expect(system).toContain('address the person with "Sie"');
      expect(system).not.toContain("spoken English");
    }
  });
});
