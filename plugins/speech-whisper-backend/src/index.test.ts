import { describe, expect, it } from "bun:test";
import {
  speechLibraryExtensionPoint,
  speechToTextEngineExtensionPoint,
  type SpeechLibraryRegisterArgs,
  type SpeechToTextEngine,
} from "@checkstack/voice-backend-api";
import plugin, { whisperEntry } from "./index";

type Init = {
  deps: Record<string, unknown>;
  init: (deps: Record<string, never>) => Promise<void>;
};

describe("the whisper plugin registration", () => {
  it("registers the entry (with an engine problem probe) and one speech to text engine bound to it", async () => {
    const registered: SpeechLibraryRegisterArgs[] = [];
    const engines: SpeechToTextEngine[] = [];
    const files = { "whisper-base.en": "/models/ggml-base.en.bin" };
    let captured: Init | undefined;
    const env = {
      getExtensionPoint: (ref: unknown) => {
        if (ref === speechLibraryExtensionPoint) {
          return {
            register: (args: SpeechLibraryRegisterArgs) => (
              registered.push(args),
              {
                localFiles: async () => files,
                localProgram: async () => undefined,
                connection: async () => undefined,
              }
            ),
          };
        }
        if (ref === speechToTextEngineExtensionPoint)
          return {
            register: (engine: SpeechToTextEngine) => engines.push(engine),
          };
        throw new Error("unexpected extension point");
      },
      registerInit: (init: Init) => {
        captured = init;
      },
    };
    (plugin as unknown as { register: (env: unknown) => void }).register(env);
    await captured!.init({});

    expect(registered).toHaveLength(1);
    expect(registered[0]!.entry).toBe(whisperEntry);
    const previous = process.env.WHISPER_CLI_PATH;
    try {
      process.env.WHISPER_CLI_PATH = "/opt/whisper-cli";
      expect(await registered[0]!.engineProblem!()).toBeUndefined();
      delete process.env.WHISPER_CLI_PATH;
      if (!Bun.which("whisper-cli"))
        expect(String(await registered[0]!.engineProblem!())).toMatch(
          /whisper-cli/,
        );
    } finally {
      if (previous === undefined) delete process.env.WHISPER_CLI_PATH;
      else process.env.WHISPER_CLI_PATH = previous;
    }
    expect(engines.map((engine) => [engine.id, engine.libraryEntryId])).toEqual(
      [["speech-whisper.whisper.cpp", "whisper-cpp"]],
    );
  });
});
