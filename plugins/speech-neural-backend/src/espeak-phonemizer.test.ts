import { describe, expect, it } from "bun:test";
import {
  createEspeakPhonemizer,
  ESPEAK_REQUIRED_REASON,
  espeakIpaToKokoro,
  type EspeakRunner,
} from "./espeak-phonemizer";

const PROGRAM = {
  command: "/data/voice/engines/espeak-ng/usr/bin/espeak-ng",
  env: { PATH: "/usr/bin", ESPEAK_DATA_PATH: "/data/espeak" },
};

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

  it("joins clauses and drops tie bars", () => {
    expect(espeakIpaToKokoro({ ipa: "votʁ sɛʁvˈis\nɛt ɛ̃disponˈibl\n" })).toBe(
      "votʁ sɛʁvˈis ɛt ɛ̃disponˈibl",
    );
    expect(espeakIpaToKokoro({ ipa: "d^ʒ‿a" })).toBe("dʒa");
  });
});
