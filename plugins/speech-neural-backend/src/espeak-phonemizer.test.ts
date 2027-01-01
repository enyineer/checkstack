import { describe, expect, it } from "bun:test";
import { tokenIds } from "./onnx-tts-engine";
import {
  assemblePieces,
  createEspeakPhonemizer,
  ESPEAK_REQUIRED_REASON,
  espeakIpaToKokoro,
  piecesOf,
  type EspeakRunner,
} from "./espeak-phonemizer";

const PROGRAM = {
  command: "/data/voice/engines/espeak-ng/usr/bin/espeak-ng",
  env: { PATH: "/usr/bin", ESPEAK_DATA_PATH: "/data/espeak" },
};

/** A runner that answers with the given stdout and records every call. */
function runner({
  stdout = "",
  exitCode = 0,
  stderr = "",
}: { stdout?: string; exitCode?: number; stderr?: string } = {}) {
  const calls: Array<Parameters<EspeakRunner["run"]>[0]> = [];
  const mock: EspeakRunner = {
    async run(args) {
      calls.push(args);
      return { stdout, stderr, exitCode };
    },
  };
  return { mock, calls };
}

describe("eSpeak NG phonemizer (a separate process)", () => {
  it("runs the installed program with an argument array, the voice and the text after --", async () => {
    const { mock, calls } = runner({ stdout: "bɔ̃ʒˈuʁ\n" });
    const phonemize = createEspeakPhonemizer({
      program: async () => PROGRAM,
      runner: mock,
    });
    expect(await phonemize({ text: "-x Bonjour", language: "fr-fr" })).toBe(
      "bɔ̃ʒˈuʁ",
    );
    expect(calls).toHaveLength(1);
    expect(calls[0]!.command).toBe(PROGRAM.command);
    expect(calls[0]!.args).toEqual([
      "-q",
      "--ipa",
      "--tie=^",
      "-v",
      "fr-fr",
      "--",
      "-x Bonjour",
    ]);
    expect(calls[0]!.env).toEqual(PROGRAM.env);
  });

  it("says what to install when the program is not there, and never runs anything", async () => {
    const { mock, calls } = runner();
    const phonemize = createEspeakPhonemizer({
      program: async () => undefined,
      runner: mock,
    });
    await expect(phonemize({ text: "hola", language: "es" })).rejects.toThrow(
      ESPEAK_REQUIRED_REASON,
    );
    expect(calls).toHaveLength(0);
  });

  it("refuses a language that is not a plain tag (no option injection)", async () => {
    const { mock, calls } = runner();
    const phonemize = createEspeakPhonemizer({
      program: async () => PROGRAM,
      runner: mock,
    });
    await expect(
      phonemize({ text: "x", language: "--stdout" }),
    ).rejects.toThrow("Invalid language");
    expect(calls).toHaveLength(0);
  });

  it("surfaces a failing program", async () => {
    const { mock } = runner({ exitCode: 2, stderr: "no voice" });
    const phonemize = createEspeakPhonemizer({
      program: async () => PROGRAM,
      runner: mock,
    });
    await expect(phonemize({ text: "x", language: "it" })).rejects.toThrow(
      "exit 2",
    );
  });

  it("runs a chunk alone when eSpeak NG splits the lines differently than the chunks", async () => {
    const calls: string[] = [];
    const phonemize = createEspeakPhonemizer({
      program: async () => PROGRAM,
      runner: {
        async run({ args }) {
          const text = args.at(-1)!;
          calls.push(text);
          return {
            stdout: text.includes("\n") ? "uno\n" : `${text}!\n`,
            stderr: "",
            exitCode: 0,
          };
        },
      },
    });
    expect(await phonemize({ text: "a, b", language: "es" })).toBe("a!, b!");
    expect(calls).toEqual(["a\nb", "a", "b"]);
  });
});

/**
 * Real `espeak-ng --ipa --tie=^` output (1.52) per language, line per clause,
 * through the whole text -> pieces -> phonemes -> Kokoro path. Expected values
 * follow misaki's EspeakG2P table.
 */
describe("espeak IPA -> Kokoro phonemes, per language", () => {
  const cases: Array<{
    language: string;
    text: string;
    stdout: string;
    expected: string;
  }> = [
    {
      language: "es",
      text: "Hola, su servicio no está disponible.",
      stdout: "ˈola\nsu seɾβˈiθjo nˈo estˈa ðˌisponˈiβle\n",
      expected: "ˈola, su seɾβˈiθjo nˈo estˈa ðˌisponˈiβle.",
    },
    {
      language: "fr-fr",
      text: "Bonjour, votre service est indisponible.",
      stdout: "bɔ̃ʒˈuʁ\nvotʁ sɛʁvˈis ɛt ɛ̃disponˈibl\n",
      expected: "bɔ̃ʒˈuʁ, votʁ sɛʁvˈis ɛt ɛ̃disponˈibl.",
    },
    {
      language: "it",
      text: "Il servizio non è raggiungibile, riprova più tardi.",
      stdout: "il servˈit^sio non e rad^ʒːʊnd^ʒˈibile\nriprˈɔva pjʊ tˈardɪ\n",
      expected: "il servˈiʦio non e raʤːʊnʤˈibile, riprˈɔva pjʊ tˈardɪ.",
    },
    {
      language: "pt-br",
      text: "Olá, o serviço está fora do ar.",
      stdout: "olˈa\nʊ sˌeɾəvˈisw estˌa fˈɔɾæ dʊ ˈar\n",
      expected: "olˈa, ʊ sˌeɾəvˈisw estˌa fˈɔɾæ dʊ ˈar.",
    },
    {
      language: "hi",
      text: "नमस्ते, आपकी सेवा उपलब्ध नहीं है",
      stdout: "nəmˈʌsteː\nˌaːpkˌi sˈeːʋaː ˌʊpəlˈʌbdʰ nˈʌhĩ hɛː\n",
      expected: "nəmˈʌsteː, ˌaːpkˌi sˈeːʋaː ˌʊpəlˈʌbdʰ nˈʌhĩ hɛː",
    },
  ];
  for (const { language, text, stdout, expected } of cases) {
    it(`${language}: ${text}`, async () => {
      const { mock } = runner({ stdout });
      const phonemize = createEspeakPhonemizer({
        program: async () => PROGRAM,
        runner: mock,
      });
      expect(await phonemize({ text, language })).toBe(
        expected.normalize("NFD"),
      );
    });
  }

  it("folds ties into Kokoro's symbols and drops the rest, as misaki does", () => {
    expect(
      espeakIpaToKokoro({ ipa: "t^ʃ d^ʒ t^s d^z a^ɪ a^ʊ e^ɪ o^ʊ ə^ʊ ɔ^ɪ s^s" }),
    ).toBe("ʧ ʤ ʦ ʣ I W A O Q Y S");
    expect(espeakIpaToKokoro({ ipa: "a-b c^d (en)word(es)" })).toBe(
      "ab cd word",
    );
    expect(espeakIpaToKokoro({ ipa: "ˈola\nmˈuj" })).toBe("ˈola mˈuj");
  });

  it("never says eSpeak NG's language marks, which carry ties as well", () => {
    for (const language of ["de", "es", "fr-fr", "it", "hi", "pt-br"])
      expect(
        espeakIpaToKokoro({
          ipa: "fɔn (^e^n)ʃˈɪft(^d^e) zɪnt (^e^n-^u^s)bˈɛst(^f^r-^f^r) (en)tˈɛst",
          language,
        }),
      ).toBe("fɔn ʃˈɪft zɪnt bˈɛst tˈɛst");
  });

  it("says words eSpeak NG reads as English with German sounds, in German only", () => {
    // Output of eSpeak NG 1.52 for "Schwifty", "Website", "Network Weather Workflow".
    const ipa =
      "(^e^n)ʃwˈɪfti(^d^e) ʊnt (^e^n)wˈɛbsa^ɪt(^d^e) (^e^n)nˈɛtwɜːk wˈɛðə wˈɜːkflə^ʊ(^d^e)";
    expect(espeakIpaToKokoro({ ipa, language: "de" })).toBe(
      "ʃvˈɪftiː ʊnt vˈɛbsIt nˈɛtvœɾk vˈɛzə vˈœɾkfloː",
    );
    expect(
      espeakIpaToKokoro({ ipa: "(^e^n)wˈɛbsa^ɪt(^f^r)", language: "fr-fr" }),
    ).toBe("wˈɛbsIt");
  });

  it("keeps a precomposed nasal vowel as its vowel once the tilde is dropped by the vocabulary", () => {
    const decomposed = espeakIpaToKokoro({ ipa: "nˈʌhĩ" });
    expect(decomposed.startsWith("nˈʌhi")).toBe(true);
    const vocab = new Map([..."nˈʌhi"].map((char, index) => [char, index + 1]));
    expect(tokenIds({ phonemes: decomposed, vocab })).toEqual([
      0, 1, 2, 3, 4, 5, 0,
    ]);
  });

  it("keeps punctuation and parentheses, and splits at them", () => {
    expect(piecesOf({ text: "Hola (mundo), ¿qué tal?" })).toEqual([
      { kind: "words", text: "Hola" },
      { kind: "mark", text: "«" },
      { kind: "words", text: "mundo" },
      { kind: "mark", text: "»," },
      { kind: "mark", text: "¿" },
      { kind: "words", text: "qué tal" },
      { kind: "mark", text: "?" },
    ]);
    expect(
      assemblePieces({
        pieces: piecesOf({ text: "Hola (mundo), ¿qué tal?" }),
        phonemes: ["ˈola", "mˈundo", "kˈe tˈal"],
      }),
    ).toBe("ˈola (mˈundo), ¿kˈe tˈal?");
  });
});

describe("German eSpeak NG phonemes", () => {
  // eSpeak NG's output for "ich nicht fünf", with the c and the cedilla apart as NFD leaves them.
  const ipa = "ɪç nɪçt fʏnf";

  it("keeps ç as the one symbol the model knows and writes ʏ as a long y", () => {
    expect(espeakIpaToKokoro({ ipa, language: "de" })).toBe("ɪç nɪçt fyːnf");
  });

  it("changes nothing for the other languages", () => {
    for (const language of ["es", "fr-fr", "it", "pt-br", "hi", undefined])
      expect(espeakIpaToKokoro({ ipa, language })).toBe(ipa.normalize("NFD"));
  });
});
