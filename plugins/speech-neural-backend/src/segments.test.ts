import { describe, expect, it } from "bun:test";
import { DEFAULT_PRONUNCIATIONS } from "./default-pronunciations";
import { ipaToPhonemes, segmentsOf } from "./segments";

describe("pronunciation segments", () => {
  it("ships the technical names that were mispronounced", () => {
    const words = DEFAULT_PRONUNCIATIONS.map((entry) =>
      entry.word.toLowerCase(),
    );
    for (const word of [
      "kubernetes",
      "redis",
      "postgresql",
      "nginx",
      "checkstack",
      "slo",
      "api",
      "url",
      "dns",
      "ssh",
      "tls",
    ]) {
      expect(words).toContain(word);
    }
  });

  it("replaces a word with an IPA pronunciation by phonemes and keeps the text around it", () => {
    const segments = segmentsOf({
      text: "Kubernetes is down, redis too",
      pronunciations: DEFAULT_PRONUNCIATIONS,
    });
    expect(segments.map((segment) => segment.kind)).toEqual([
      "phonemes",
      "text",
      "phonemes",
      "text",
    ]);
    expect(segments[0]).toEqual({ kind: "phonemes", phonemes: "kˌubɚnˈɛtiz" });
    expect(segments[1]).toEqual({ kind: "text", text: " is down, " });
  });

  it("matches whole words only", () => {
    expect(
      segmentsOf({
        text: "The apix and rapid dnsx",
        pronunciations: DEFAULT_PRONUNCIATIONS,
      }),
    ).toEqual([{ kind: "text", text: "The apix and rapid dnsx" }]);
  });

  it("a respelling is read as ordinary words and the later entry of a word wins", () => {
    const segments = segmentsOf({
      text: "Kubernetes and Grafana",
      pronunciations: [
        ...DEFAULT_PRONUNCIATIONS,
        { word: "kubernetes", kind: "respelling", value: "koo ber net eez" },
        { word: "Grafana", kind: "ipa", value: "ɡɹəfˈɑnə" },
      ],
    });
    expect(segments).toEqual([
      { kind: "text", text: " koo ber net eez and " },
      { kind: "phonemes", phonemes: "ɡɹəfˈɑnə" },
    ]);
  });

  it("converts standard IPA diphthongs to the model's single letters", () => {
    expect(ipaToPhonemes({ ipa: "/ˈkeɪ ˈaɪ oʊ aʊ ɔɪ dʒ tʃ/" })).toBe(
      "ˈkA ˈI O W Y ʤ ʧ",
    );
  });
});
