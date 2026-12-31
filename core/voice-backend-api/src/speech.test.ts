import { describe, expect, it } from "bun:test";
import type { SpeechReply } from "@checkstack/voice-common";
import { builtInMessages } from "./flow-compile";
import { recognitionHints, understandSpeech } from "./speech";

describe("recognitionHints for a German call", () => {
  it("keeps the names, the German phrases and the words of what was said", () => {
    const hints = recognitionHints({
      phrases: ["ich übernehme", "bestätigen"],
      variables: { "system.name": "Jellyfin" },
      spoken: ["Die HTTP-Prüfung auf Jellyfin meldet eine Zeitüberschreitung."],
    });
    expect(hints.slice(0, 3)).toEqual([
      "Jellyfin",
      "ich übernehme",
      "bestätigen",
    ]);
    expect(hints).toContain("Zeitüberschreitung");
  });
});

describe("the interpreter's own sentences in German", () => {
  it("has every one of them, so a German call never falls back to English", () => {
    const german = builtInMessages({ locale: "de" });
    const english = builtInMessages({ locale: "en" });
    expect(Object.keys(german).toSorted()).toEqual(
      Object.keys(english).toSorted(),
    );
    for (const [key, text] of Object.entries(german))
      expect(text).not.toBe(english[key as keyof typeof english]);
    expect(german.technicalFailure).toContain("schiefgegangen");
    expect(german.followUpWithKeys).toContain("Taste");
  });
});

describe("understandSpeech", () => {
  const step = {
    id: "talk",
    mode: "assistant",
    speech: [{ id: "acknowledge", label: "Bestätigen", phrases: ["ich übernehme"] }],
  };
  const ask = async ({ text, reply }: { text: string; reply?: SpeechReply }) => {
    const asked: string[] = [];
    const result = await understandSpeech({
      step,
      text,
      confidence: 1,
      responder: {
        respond: async ({ transcript }) => {
          asked.push(transcript);
          return reply;
        },
      },
    });
    return { asked, result };
  };
  const escalate: SpeechReply = { kind: "intent", intent: "escalate" };
  const down: SpeechReply = { kind: "unanswered", reason: "connection" };

  it("does not ask the assistant for a plain answer", async () => {
    expect(await ask({ text: "Ja, ich übernehme das." })).toEqual({ asked: [], result: undefined });
  });

  it("asks it when the caller changes their mind or says more", async () => {
    for (const text of [
      "Ich übernehme das, ach nein, geben Sie es lieber weiter.",
      "Ich übernehme das gleich, aber rufen Sie bitte auch Anna an.",
    ])
      expect(await ask({ text, reply: escalate })).toEqual({ asked: [text], result: escalate });
  });

  it("without an answer from it, a clear phrase still counts and a taken back one does not", async () => {
    const clear = "Ich übernehme das gleich, aber rufen Sie bitte auch Anna an.";
    expect((await ask({ text: clear, reply: down })).result).toBeUndefined();
    const unclear = "Ich übernehme das, ach nein, geben Sie es lieber weiter.";
    expect((await ask({ text: unclear, reply: down })).result).toEqual(down);
  });
});
