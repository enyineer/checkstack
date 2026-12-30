import { describe, expect, it } from "bun:test";
import { recognitionHints } from "./speech";

describe("recognitionHints", () => {
  it("puts the call's names first, then the step's phrases and the words just spoken", () => {
    const hints = recognitionHints({
      variables: { "system.name": "Payments", "call.locale": "en" },
      phrases: ["yes", "acknowledge"],
      spoken: ["Jellyfin fails its HTTP check with status 503."],
    });
    expect(hints.slice(0, 3)).toEqual(["Payments", "yes", "acknowledge"]);
    expect(hints).toContain("Jellyfin");
    expect(hints).toContain("HTTP");
    expect(hints).not.toContain("en");
    expect(hints).not.toContain("with");
  });

  it("is bounded and names nothing twice", () => {
    const hints = recognitionHints({
      phrases: ["Payments", "payments"],
      variables: { "system.name": "Payments" },
      spoken: [
        Array.from({ length: 80 }, (_, index) => `Service${index}`).join(" "),
      ],
    });
    expect(hints).toHaveLength(40);
    expect(hints.filter((hint) => /^payments$/i.test(hint))).toHaveLength(1);
  });
});
