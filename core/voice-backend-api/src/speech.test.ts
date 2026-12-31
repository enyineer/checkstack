import { describe, expect, it } from "bun:test";
import { builtInMessages } from "./flow-compile";
import { recognitionHints } from "./speech";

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
    expect(german.cannotAnswer).toContain("weiß ich gerade leider nicht");
    expect(german.followUpWithKeys).toContain("Tasten");
  });
});
