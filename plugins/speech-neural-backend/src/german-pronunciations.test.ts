import { describe, expect, it } from "bun:test";
import {
  closeUpPunctuation,
  GERMAN_PRONUNCIATIONS,
  germanIpaToPhonemes,
} from "./german-pronunciations";
import { segmentsOf } from "./segments";

/** The characters of the model's vocabulary (Kokoro's tokenizer.json). */
const VOCAB = new Set("$;:,.!?—…\"()“” ̃ʣʥʦʨᵝꭧAIOQSTWYᵊabcdefhijklmnopqrstuvwxyzɑɐɒæβɔɕçɖðʤəɚɛɜɟɡɥɨɪʝɯɰŋɳɲɴøɸθœɹɾɻʁɽʂʃʈʧʊʋʌɣɤχʎʒʔˈˌːʰʲ↓→↗↘ᵻ");

const spoken = (text: string) =>
  segmentsOf({
    text,
    pronunciations: GERMAN_PRONUNCIATIONS,
    toPhonemes: germanIpaToPhonemes,
  });

describe("German pronunciations", () => {
  it("uses only symbols the model knows (an unknown one is dropped in silence)", () => {
    for (const { word, value } of GERMAN_PRONUNCIATIONS)
      expect({
        word,
        unknown: [...germanIpaToPhonemes({ ipa: value })].filter(
          (symbol) => !VOCAB.has(symbol),
        ),
      }).toEqual({ word, unknown: [] });
  });

  it("covers the names and IT words of alerts, as written and as spelled", () => {
    for (const word of [
      "Checkstack",
      "Jellyfin",
      "Webserver",
      "Kubernetes",
      "Home Assistant",
      "H T T P",
      "H T T P S",
      "A P I",
      "S L O",
      "Bad Gateway",
    ])
      expect(spoken(`Fehler: ${word}.`).map((part) => part.kind)).toEqual([
        "text",
        "phonemes",
        "text",
      ]);
  });

  it("keeps the German r of a word an administrator writes in IPA", () => {
    expect(germanIpaToPhonemes({ ipa: "/ɡʁaˈfaːna r/" })).toBe("ɡʁaˈfaːna r");
    expect(germanIpaToPhonemes({ ipa: "dʒaɪ fʏnf" })).toBe("ʤI fyːnf");
  });

  it("does not match inside a word with umlauts", () => {
    expect(spoken("ÜIP").map((part) => part.kind)).toEqual(["text"]);
  });

  it("leaves no space before the punctuation after a replaced word", () => {
    expect(closeUpPunctuation({ phonemes: "ʤˈɛliːfɪn , zIt ." })).toBe(
      "ʤˈɛliːfɪn, zIt.",
    );
  });
});
