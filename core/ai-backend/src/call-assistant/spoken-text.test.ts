import { describe, expect, it } from "bun:test";
import { composeSystemPrompt, respondSystemPrompt } from "./call-assistant";
import {
  isWrittenReport,
  parseDecision,
  toSpokenText,
} from "./spoken-text";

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
    expect(parseDecision({ text: "NONE" })).toMatchObject({ kind: "none" });
  });

  it("is not fooled by a decision that is not the final line, prose, or malformed lines", () => {
    expect(
      parseDecision({
        text: "ACTION acknowledge\nbut actually I changed my mind",
      }),
    ).toMatchObject({ kind: "none" });
    expect(parseDecision({ text: "ACTION" })).toMatchObject({ kind: "none" });
    expect(parseDecision({ text: "ACTION ack now" })).toMatchObject({ kind: "none" });
    expect(parseDecision({ text: "" })).toMatchObject({ kind: "none" });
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

describe("parseDecision on what models really answer", () => {
  const spoken = (text: string) => ({ kind: "speak" as const, text });
  const DOWN = "Jellyfin answers its HTTP check with status 503.";

  it.each([
    ["plain prose", DOWN, DOWN],
    ["quoted prose", `"${DOWN}"`, DOWN],
    ["SAY in markdown", `**SAY** ${DOWN}`, DOWN],
    ["SAY with a colon", `SAY: ${DOWN}`, DOWN],
    ["SAY in quotes", `SAY "${DOWN}"`, DOWN],
    ["a code fence", "```\nSAY " + DOWN + "\n```", DOWN],
    ["reasoning first", `<think>Let me see. ACTION hangup</think>\nSAY ${DOWN}`, DOWN],
    ["a preface line", `I looked it up.\nSAY ${DOWN}`, DOWN],
    ["SAY first of several lines", "SAY Jellyfin is failing.\nIt returns status 503.", "Jellyfin is failing. It returns status 503."],
    ["a list", "The check fails:\n- status 503\n- since this morning", "status 503 since this morning"],
    ["a sentence starting with Say", "Say the word and I will tell you more about it.", "Say the word and I will tell you more about it."],
  ])("speaks %s", (_name, reply, expected) => {
    expect(parseDecision({ text: reply })).toEqual(spoken(expected));
  });

  it.each([
    ["a plain action", "ACTION take-over", "take-over"],
    ["an id with digits", "ACTION level2", "level2"],
    ["markdown", "**ACTION acknowledge**", "acknowledge"],
    ["a colon and a period", "ACTION: acknowledge.", "acknowledge"],
    ["backticks", "`ACTION acknowledge`", "acknowledge"],
    ["a list item", "- ACTION acknowledge", "acknowledge"],
    ["a fence", "```text\nACTION acknowledge\n```", "acknowledge"],
  ])("takes %s", (_name, reply, action) => {
    expect(parseDecision({ text: reply })).toEqual({ kind: "action", action });
  });

  it.each([
    ["NONE", "NONE"],
    ["NONE with a reason", "NONE - I am not sure what they mean."],
    ["none after prose", "That was unclear.\nNone."],
    ["an action inside prose", "You could reply ACTION acknowledge to take it."],
    ["a claim in prose", "I have acknowledged the problem for you."],
    ["a claim after SAY", "SAY I've now escalated it."],
    ["two different actions", "ACTION acknowledge\nACTION escalate"],
    ["a refusal", "I'm sorry, but I can't help with that."],
    ["one bare word", "acknowledge"],
    ["tool-call markup", "<tool_call>{\"name\": \"x\"}</tool_call>"],
    ["JSON", "{\"action\": \"acknowledge\"}"],
    ["only reasoning", "<think>hmm</think>"],
  ])("hears nothing in %s", (_name, reply) => {
    expect(parseDecision({ text: reply })).toMatchObject({ kind: "none" });
  });
});

describe("isWrittenReport", () => {
  it("catches headings and lists, and leaves spoken sentences alone", () => {
    expect(
      isWrittenReport({
        text: "Based on the data gathered:\nCurrent State of the Payments system:\n- There is no system called Payments\n- There are no active incidents",
      }),
    ).toBe(true);
    expect(isWrittenReport({ text: "## Status\nAll fine." })).toBe(true);
    expect(
      isWrittenReport({ text: "Payments fails its check. It returns 503." }),
    ).toBe(false);
  });
});

describe("toSpokenText at its limit", () => {
  it("ends on a finished sentence when that keeps most of the answer", () => {
    expect(
      toSpokenText({
        text: "Jellyfin is failing with status 503. It started this morning at nine",
        maxWords: 9,
      }),
    ).toBe("Jellyfin is failing with status 503.");
  });
});

describe("parseDecision on German answers", () => {
  it.each([
    "Ich habe die Meldung bestätigt.",
    "SAY Ich habe den Alarm jetzt an die nächste Person weitergeleitet.",
    "Den Alarm habe ich quittiert.",
    "Ich werde das Problem eskalieren.",
    "Ich bestätige die Meldung für Sie.",
    "Ich leite den Alarm an Anna weiter.",
    "Ich starte den Dienst neu.",
    "Es tut mir leid, aber ich kann Ihnen dabei nicht helfen.",
    "Leider kann ich dabei nicht weiterhelfen.",
  ])("never says %s", (reply) => {
    expect(parseDecision({ text: reply })).toMatchObject({ kind: "none" });
  });

  it.each([
    "Die Prüfung meldet seit 14 Uhr den Status 503.",
    "Ich habe nachgesehen, noch niemand hat bestätigt.",
    "Die Meldung ist noch nicht bestätigt.",
    "Ich kann die Ursache nicht erkennen, die Prüfung meldet 503.",
  ])("says %s", (reply) => {
    expect(parseDecision({ text: reply })).toEqual({
      kind: "speak",
      text: reply,
    });
  });
});

describe("the call assistant's examples in German", () => {
  it("gives German phrases for the actions of a German call only", () => {
    const system = (locale: string) =>
      respondSystemPrompt({
        allowedActions: ["acknowledge", "decline"],
        maxWords: 10,
        locale,
        prompt: "Übernehmen Sie?",
      });
    expect(system("de")).toContain('in the language of the call "ja", "ich übernehme"');
    expect(system("de")).toContain("zwölf Prozent");
    expect(system("en")).not.toContain("ich übernehme");
  });

  it("drops a German report about its search as a call text", () => {
    expect(
      isWrittenReport({ text: "Aktueller Stand:\nDie Prüfung schlägt fehl." }),
    ).toBe(true);
  });
});
