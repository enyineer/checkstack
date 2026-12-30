import { describe, expect, it } from "bun:test";
import { PronunciationListSchema } from "@checkstack/voice-common";
import { listedBuiltIns } from "./pronunciation-service";

describe("listedBuiltIns", () => {
  it("lists what a voice knows even when it is no single word, in the shape the API returns", () => {
    const builtIn = listedBuiltIns({
      entries: [
        { word: "Home Assistant", kind: "ipa", value: "hˈoːm ɛsˈɪstənt" },
        { word: "Kubernetes", kind: "ipa", value: "kˌuːbɜnˈeːtəs" },
      ],
    });
    expect(PronunciationListSchema.parse({ custom: [], builtIn }).builtIn).toHaveLength(2);
  });

  it("shows an abbreviation once, as it is written", () => {
    const words = listedBuiltIns({
      entries: [
        { word: "API", kind: "ipa", value: "a" },
        { word: "A P I", kind: "ipa", value: "a" },
        { word: "H T T P", kind: "ipa", value: "b" },
      ],
    }).map((entry) => entry.word);
    expect(words).toEqual(["API", "HTTP"]);
  });

  it("shows a word that two voices know once", () => {
    const words = listedBuiltIns({
      entries: [
        { word: "Docker", kind: "ipa", value: "en" },
        { word: "docker", kind: "ipa", value: "de" },
      ],
    }).map((entry) => entry.word);
    expect(words).toEqual(["Docker"]);
  });
});
