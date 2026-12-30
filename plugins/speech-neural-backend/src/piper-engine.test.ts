import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { espeakIpaRaw } from "./espeak-phonemizer";
import { createPiperEngine, piperIds, piperPieces } from "./piper-engine";

const CONFIG = {
  audio: { sample_rate: 22_050 },
  espeak: { voice: "de" },
  inference: { noise_scale: 0.5, length_scale: 1, noise_w: 0.3 },
  phoneme_id_map: {
    _: [0],
    "^": [1],
    $: [2],
    a: [10],
    ɪ: [11],
    aɪ: [12],
    " ": [3],
    z: [13],
    "ˈ": [14],
    t: [15],
    c: [16],
    "̧": [17],
  },
  vowel_clusters: [["a", "ɪ"]],
};

describe("piperIds", () => {
  it("pads each symbol, joins the diphthongs the model knows and drops the rest", () => {
    expect(piperIds({ phonemes: "zˈaɪt?", config: CONFIG })).toEqual([
      1, 0, 13, 0, 14, 0, 12, 0, 15, 0, 2,
    ]);
  });
  it("splits a letter with a mark into the letter and the mark", () => {
    expect(piperIds({ phonemes: "ç", config: CONFIG })).toEqual([
      1, 0, 16, 0, 17, 0, 2,
    ]);
  });
});

describe("piperPieces", () => {
  it("uses ipa as written and respellings as words, without losing text", () => {
    expect(
      piperPieces({
        text: "Alarm auf Jellyfin und db.",
        pronunciations: [
          { word: "jellyfin", kind: "ipa", value: "/dʒˈɛlifɪn/" },
          { word: "db", kind: "respelling", value: "Datenbank" },
        ],
      }),
    ).toEqual([
      { text: "Alarm auf " },
      { phonemes: "dʒˈɛlifɪn" },
      { text: " und Datenbank." },
    ]);
  });
});

describe("espeakIpaRaw", () => {
  it("keeps eSpeak NG's notation and drops language switches", () => {
    expect(espeakIpaRaw({ ipa: "(en)tʃˈɛk(de)\n zˈaɪt\n" })).toBe(
      "tʃˈɛk zˈaɪt",
    );
  });
});

describe("the Piper engine", () => {
  let dir: string;
  beforeAll(async () => {
    dir = await mkdtemp(path.join(tmpdir(), "piper-test-"));
    await writeFile(path.join(dir, "c.json"), JSON.stringify(CONFIG));
  });
  afterAll(() => rm(dir, { recursive: true, force: true }));

  const engine = ({ ran }: { ran: number[][] }) =>
    createPiperEngine({
      files: async () => ({
        "model-thorsten": path.join(dir, "m.onnx"),
        "config-thorsten": path.join(dir, "c.json"),
      }),
      missingReason: "not installed",
      phonemize: async () => "zˈaɪt",
      runtime: {
        createSession: async () => ({
          run: async ({ ids }) => {
            ran.push([...ids]);
            return new Float32Array(2205).fill(0.5);
          },
        }),
      },
    });

  it("speaks German at 8 kHz", async () => {
    const ran: number[][] = [];
    const result = await engine({ ran }).synthesize({
      text: "seit",
      locale: "de",
    });
    expect(ran).toEqual([[1, 0, 13, 0, 14, 0, 12, 0, 15, 0, 2]]);
    expect(result.format).toBe("pcm_s16le_8k");
    expect(result.durationMs).toBe(100);
  });

  it("refuses another language instead of speaking it with a German voice", async () => {
    await expect(
      engine({ ran: [] }).synthesize({ text: "hello", locale: "en" }),
    ).rejects.toThrow("German only");
  });
});
