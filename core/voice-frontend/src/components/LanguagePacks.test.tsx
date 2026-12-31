import { describe, expect, it } from "bun:test";
import type { SpeechLibraryPack } from "@checkstack/voice-common";
import { packState, searchPacks } from "./LanguagePacks";
import { recognitionPackFor } from "./FlowLanguageNotice";

const pack = (
  id: string,
  label: string,
  languages: string[],
  overrides: Partial<SpeechLibraryPack> = {},
): SpeechLibraryPack => ({
  id,
  label,
  languages,
  sizeBytes: 1,
  installed: false,
  suggested: false,
  servers: [],
  ...overrides,
});

const packs = [
  pack("fr-de", "French and German", ["fr", "de"]),
  pack("bg-bn", "Gujarati and Bangla", ["gu", "bn"]),
  pack("bn", "Bangla", ["bn"]),
];
const server = (state: "ready" | "installing" | "failed", reason?: string) => ({
  label: "a",
  thisServer: true,
  state,
  ...(reason ? { reason } : {}),
});

describe("searching language packs", () => {
  const ids = (search: string) =>
    searchPacks({ packs, search }).map((item) => item.id);

  it("finds by name, language name and code, all words", () => {
    expect(ids("german")).toEqual(["fr-de"]);
    expect(ids("de")).toEqual(["fr-de"]);
    expect(ids("bangla gujarati")).toEqual(["bg-bn"]);
    expect(ids("")).toHaveLength(3);
    expect(ids("klingon")).toEqual([]);
  });
});

describe("the state of a pack", () => {
  const of = (servers: SpeechLibraryPack["servers"]) =>
    packState({ pack: pack("a", "A", ["de"], { installed: true, servers }) });

  it("says nothing for a pack that is not chosen", () => {
    expect(packState({ pack: packs[0]! })).toBeUndefined();
  });

  it("reports a failure before downloading before ready", () => {
    expect(of([server("ready"), server("failed", "No space")])).toEqual({
      text: "No space",
      failed: true,
    });
    expect(of([server("installing")])?.text).toBe("Downloading");
    expect(of([server("ready")])?.text).toBe("Ready");
    expect(of([])?.text).toBe("Waiting for a server");
  });
});

describe("the pack a flow language is offered", () => {
  it("takes the recommended entry's dedicated pack", () => {
    const library = {
      recommendedRecognitionId: "x",
      entries: [{ meta: { id: "x" }, packs }],
    } as unknown as Parameters<typeof recognitionPackFor>[0]["library"];
    expect(recognitionPackFor({ library, language: "de" })?.pack.id).toBe(
      "fr-de",
    );
    expect(
      recognitionPackFor({
        library: { ...library, recommendedRecognitionId: null },
        language: "de",
      }),
    ).toBeUndefined();
  });
});
