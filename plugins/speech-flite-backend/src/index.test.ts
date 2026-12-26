import { describe, expect, it } from "bun:test";
import {
  speechLibraryExtensionPoint,
  ttsEngineExtensionPoint,
  type SpeechLibraryRegisterArgs,
  type TtsEngine,
} from "@checkstack/voice-backend-api";
import plugin from "./index";
import { fliteEntry } from "./entries";

describe("speech-flite plugin", () => {
  it("registers its entry and its engine through the public extension points", async () => {
    const entries: SpeechLibraryRegisterArgs[] = [];
    const engines: TtsEngine[] = [];
    const extensionPoints = new Map<unknown, unknown>([
      [
        speechLibraryExtensionPoint,
        {
          register: (args: SpeechLibraryRegisterArgs) => (
            entries.push(args),
            {
              localFiles: async () => undefined,
              localProgram: async () => undefined,
              connection: async () => undefined,
            }
          ),
        },
      ],
      [
        ttsEngineExtensionPoint,
        { register: (engine: TtsEngine) => void engines.push(engine) },
      ],
    ]);
    let init: (() => Promise<void>) | undefined;
    plugin.register({
      getExtensionPoint: (ref: unknown) => extensionPoints.get(ref),
      registerInit: (args: { init: () => Promise<void> }) => (init = args.init),
    } as never);
    await init!();
    expect(entries.map((args) => args.entry)).toEqual([fliteEntry]);
    expect(engines.map((engine) => engine.id)).toEqual(["flite"]);
    expect(engines[0]!.libraryEntryId).toBe(fliteEntry.meta.id);
    expect(await engines[0]!.checkAvailable()).toMatchObject({
      available: false,
    });
  });
});
