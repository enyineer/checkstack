import { describe, expect, it } from "bun:test";
import { asksToEnd, isPlainGoodbye, withoutFarewell } from "./farewell";

const rules = [
  { id: "acknowledge", label: "Acknowledge", phrases: ["yes", "ja"] },
];
const plain = (text: string) => isPlainGoodbye({ text, rules });

describe("isPlainGoodbye", () => {
  it.each([
    "Hang up.",
    "Goodbye",
    "ok, bye bye",
    "Leg auf!",
    "Bitte leg auf.",
    "Sie können auflegen.",
    "Tschüss.",
    "Auf Wiederhören",
  ])("ends the call for %s", (text) => {
    expect(plain(text)).toBe(true);
  });

  it.each([
    "Leg nicht auf.",
    "Nicht auflegen!",
    "Don't hang up",
    "Do not hang up yet",
    "Yes, goodbye",
    "Ja, tschüss",
    "Before you hang up tell me what is broken and since when",
    "What is wrong?",
  ])("leaves %s to the assistant", (text) => {
    expect(plain(text)).toBe(false);
  });
});

describe("asksToEnd", () => {
  it.each([
    "Nein, will ich nicht. Bitte leg auf.",
    "No thanks, that's all.",
    "Danke, das war's.",
    "Mehr brauche ich nicht, tschüss",
  ])("reads %s as done", (text) => {
    expect(asksToEnd({ text })).toBe(true);
  });

  it.each([
    "Leg noch nicht auf.",
    "Don't hang up.",
    "Nicht auflegen, ich habe noch eine Frage.",
    "Wie lange ist das schon so?",
  ])("does not read %s as done", (text) => {
    expect(asksToEnd({ text })).toBe(false);
  });
});

describe("withoutFarewell", () => {
  it.each([
    ["Dann beende ich das Gespräch. Auf Wiederhören!", ""],
    ["Alles klar. Tschüss.", "Alles klar."],
    ["It is still down. Goodbye!", "It is still down."],
    ["Fine, I'll hang up now.", ""],
  ])("takes the farewell out of %s", (text, rest) => {
    expect(withoutFarewell({ text })).toEqual({ farewell: true, rest });
  });

  it.each([
    "Soll ich auflegen?",
    "Der Server ist nicht erreichbar.",
    "The bypass is down.",
  ])("leaves %s alone", (text) => {
    expect(withoutFarewell({ text }).farewell).toBe(false);
  });
});
