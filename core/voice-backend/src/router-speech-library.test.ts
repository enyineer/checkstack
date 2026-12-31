import { defaultCallFlowGraph } from "@checkstack/voice-common";
import { describe, expect, it } from "bun:test";
import {
  callRouter,
  callRouterError,
  userPrincipal,
} from "@checkstack/test-utils-backend";
import type { CallConversationEngine } from "@checkstack/voice-backend-api";
import {
  voiceAccess,
  type SpeechLibraryEntryStatus,
} from "@checkstack/voice-common";
import { createAssistantSettingsService } from "./assistant-settings";
import type { SpeechLibraryService } from "./library/library-service";
import { createBuiltInFlowNodeTypeRegistry } from "./flow-nodes";
import {
  createVoiceRouter,
  PREVIEW_SAMPLE,
  PREVIEW_SAMPLES,
  VOICE_PREPARING_REASON,
  type VoiceRouterDeps,
} from "./router";
import { parseWavPcm16 } from "@checkstack/voice-backend-api";

const admin = userPrincipal({
  id: "admin",
  rules: [
    voiceAccess.provider.qualifiedId,
    voiceAccess.callFlow.operate.qualifiedId,
  ],
});
const operator = userPrincipal({
  id: "operator",
  rules: [voiceAccess.callFlow.manage.qualifiedId],
});

function memoryConfig() {
  const rows = new Map<string, unknown>();
  return {
    list: async () => [...rows.keys()],
    get: async ({ id }: { id: string }) => rows.get(id) as never,
    set: async ({ id, data }: { id: string; data: unknown }) =>
      void rows.set(id, data),
    delete: async ({ id }: { id: string }) => void rows.delete(id),
  };
}

const engine: CallConversationEngine = {
  id: "fake-ai",
  label: "Test assistant",
  isAvailable: async () => true,
  listConnections: async () => [],
  compose: async () => ({ text: "x" }),
  respond: async () => ({ kind: "none" }),
};

function setup({
  entries = [],
  activeProviderId,
  extra = {},
}: {
  entries?: SpeechLibraryEntryStatus[];
  activeProviderId?: string;
  extra?: Partial<VoiceRouterDeps>;
} = {}) {
  const calls: unknown[] = [];
  const library = {
    list: async () => ({
      entries,
      storage: { state: "ready" as const },
      preferences: {
        tts: { default: null, byLocale: {} },
        stt: { default: null, byLocale: {} },
      },
    }),
    install: async (args: unknown) => void calls.push({ install: args }),
    uninstall: async (args: unknown) => void calls.push({ uninstall: args }),
    setVoice: async (args: unknown) => void calls.push({ setVoice: args }),
    setSpeed: async (args: unknown) => void calls.push({ setSpeed: args }),
  } as unknown as SpeechLibraryService;
  const router = createVoiceRouter({
    flows: {} as never,
    flowNodes: createBuiltInFlowNodeTypeRegistry(),
    calls: {} as never,
    providers: {
      get: (id: string) =>
        id === "sip"
          ? { id, capabilities: { usesPlatformSpeech: true } }
          : id === "twilio"
            ? { id, capabilities: { usesPlatformSpeech: false } }
            : undefined,
    } as never,
    monitor: { observe: async () => {}, status: async () => {} },
    recheckProvider: async () => {},
    providerConfig: {
      getActiveId: async () => activeProviderId,
      setActive: async (args: unknown) => void calls.push({ setActive: args }),
    } as never,
    ttsStatus: async () =>
      ({ available: true, engineId: "test-plugin.local-engine" }) as never,
    speech: {
      status: async () => ({
        available: false,
        engineId: null,
        reason: "no engine",
      }),
      conversationEngine: () => engine,
    },
    library,
    tts: {
      synthesizeWith: async () => ({
        audio: new Uint8Array(),
        format: "pcm_s16le_8k" as const,
        durationMs: 0,
      }),
      speaks: async () => true,
      synthesize: async () => {
        throw new Error("not used");
      },
      engineIdOfEntry: ({ entryId }: { entryId: string }) =>
        `test-plugin.${entryId}`,
    },
    pronunciations: {} as never,
    prerender: { flow: async () => {}, forget: async () => {} },
    assistantSettings: createAssistantSettingsService({
      config: memoryConfig(),
      engine: () => engine,
    }),
    rpcClientAsUser: async () => ({}) as never,
    calleeTimeZone: async () => undefined,
    instanceName: () => "Checkstack",
    ...extra,
  });
  return { router, calls };
}

describe("speech library procedures (the one mechanism for engines and models)", () => {
  it("installs an entry and passes the chosen variant (a model) through", async () => {
    const { router, calls } = setup();
    await callRouter({
      procedure: router.installSpeechEntry,
      input: { entryId: "test-stt", variantId: "test-base" },
      as: admin,
    });
    expect(calls).toEqual([
      {
        install: {
          entryId: "test-stt",
          userId: "admin",
          acknowledgeLicense: undefined,
          variantId: "test-base",
        },
      },
    ]);
  });

  it("uninstalls through the same procedure for every engine", async () => {
    const { router, calls } = setup();
    await callRouter({
      procedure: router.uninstallSpeechEntry,
      input: { entryId: "test-stt" },
      as: admin,
    });
    expect(calls).toEqual([{ uninstall: { entryId: "test-stt" } }]);
  });

  it("is for the provider rule only: a flow manager cannot read, install or uninstall", async () => {
    const { router } = setup();
    for (const call of [
      () =>
        callRouterError({
          procedure: router.getSpeechLibrary,
          input: undefined,
          as: operator,
        }),
      () =>
        callRouterError({
          procedure: router.installSpeechEntry,
          input: { entryId: "local-tts" },
          as: operator,
        }),
      () =>
        callRouterError({
          procedure: router.uninstallSpeechEntry,
          input: { entryId: "local-tts" },
          as: operator,
        }),
    ]) {
      expect(await call()).toMatchObject({ code: "FORBIDDEN" });
    }
  });

  it("no longer has the old speech-model procedures", () => {
    const { router } = setup();
    expect("enableSpeechRecognition" in router).toBe(false);
    expect("getSpeechRecognition" in router).toBe(false);
    expect("removeSpeechModel" in router).toBe(false);
  });

  const localTts = (
    state: "ready" | "installing" | "failed",
  ): SpeechLibraryEntryStatus => ({
    meta: {
      id: "local-tts",
      name: "Local TTS (test)",
      kind: "tts",
      setup: "install",
      summary: "s",
      requirements: {
        cpuCores: 1,
        ramMb: 1,
        diskMb: 1,
        gpu: "none",
        arches: ["x64"],
      },
      latency: "fast",
      languages: { kind: "tags", tags: ["en"] },
      cost: "Free",
      privacy: "local",
      pros: [],
      cons: [],
      licenses: [{ spdx: "MIT", scope: "engine" }],
      installOnRequest: true,
    },
    installed: true,
    configured: true,
    installedAt: null,
    licenseAcknowledgedAt: null,
    licenseAcknowledgedBy: null,
    connection: null,
    settings: null,
    pods: [
      {
        label: "a",
        thisServer: true,
        state,
        meetsRequirements: true,
        requirementIssues: [],
        ...(state === "failed" ? { reason: "download failed" } : {}),
      },
    ],
    downloadBytes: 1,
    onlyWithProviderName: null,
    packs: [],
    variants: [],
    voices: [],
    speedRange: null,
    speed: 1,
    speedByLanguage: {},
    files: [],
  });

  it("says whether the active provider needs a voice of ours to place calls", async () => {
    const noVoice: Partial<VoiceRouterDeps> = {
      ttsStatus: async () => ({ available: false, engineId: null, reason: "No voice is installed." }) as never,
      rpcClientAsUser: async () =>
        ({ forPlugin: () => ({ getUserDeliveryChannels: async () => [] }) }) as never,
    };
    for (const [activeProviderId, needed] of [["sip", true], ["twilio", false]] as const) {
      const { router } = setup({ activeProviderId, extra: noVoice });
      const status = await callRouter({ procedure: router.getVoiceStatus, input: undefined, as: admin });
      expect(status).toMatchObject({
        activeProviderId,
        activeProviderUsesPlatformSpeech: needed,
        tts: { available: false },
      });
    }
  });

  it("says that speech recognition is being installed, not that no server is connected", async () => {
    const listening = (state: "installing" | "failed") => ({
      ...localTts(state),
      meta: { ...localTts(state).meta, kind: "stt" as const },
    });
    const speech = {
      status: async () => ({
        available: false,
        engineId: null,
        reason: "No speech server is connected.",
      }),
      conversationEngine: () => engine,
    } as never;
    const reasonWith = async (state: "installing" | "failed") => {
      const { router } = setup({
        entries: [listening(state)],
        extra: {
          speech,
          rpcClientAsUser: async () =>
            ({
              forPlugin: () => ({ getUserDeliveryChannels: async () => [] }),
            }) as never,
        },
      });
      const status = await callRouter({
        procedure: router.getVoiceStatus,
        input: undefined,
        as: admin,
      });
      return status.speech.recognition;
    };
    expect(await reasonWith("installing")).toEqual({
      available: false,
      reason:
        "Speech recognition is being installed. It is ready in a few minutes.",
    });
    expect(await reasonWith("failed")).toEqual({
      available: false,
      reason: "No speech server is connected.",
    });
  });

  describe("a voice is required before calls are activated", () => {
    it("refuses to activate a provider that speaks with the platform when no engine is installed", async () => {
      const { router, calls } = setup();
      const error = await callRouterError({
        procedure: router.setActiveProvider,
        input: { providerId: "sip" },
        as: admin,
      });
      expect(error).toMatchObject({ code: "BAD_REQUEST" });
      expect(error.message).toContain(
        "Calls have no voice yet. Install one first",
      );
      expect(calls).toEqual([]);
    });

    it("refuses while the engine installs or after it failed, with the reason", async () => {
      const installing = setup({ entries: [localTts("installing")] });
      expect(
        await callRouterError({
          procedure: installing.router.setActiveProvider,
          input: { providerId: "sip" },
          as: admin,
        }),
      ).toMatchObject({ code: "BAD_REQUEST" });
      const failed = setup({ entries: [localTts("failed")] });
      const error = await callRouterError({
        procedure: failed.router.setActiveProvider,
        input: { providerId: "sip" },
        as: admin,
      });
      expect(error.message).toContain("download failed");
    });

    it("activates once a local engine is ready", async () => {
      const { router, calls } = setup({ entries: [localTts("ready")] });
      await callRouter({
        procedure: router.setActiveProvider,
        input: { providerId: "sip" },
        as: admin,
      });
      expect(calls).toEqual([{ setActive: { providerId: "sip" } }]);
    });

    it("does not gate a provider with its own speech (Twilio)", async () => {
      const { router, calls } = setup();
      await callRouter({
        procedure: router.setActiveProvider,
        input: { providerId: "twilio" },
        as: admin,
      });
      expect(calls).toEqual([{ setActive: { providerId: "twilio" } }]);
    });

    it("blocks uninstalling the last ready engine while a platform-speech provider is active", async () => {
      const { router, calls } = setup({
        entries: [localTts("ready")],
        activeProviderId: "sip",
      });
      const error = await callRouterError({
        procedure: router.uninstallSpeechEntry,
        input: { entryId: "local-tts" },
        as: admin,
      });
      expect(error).toMatchObject({ code: "BAD_REQUEST" });
      expect(error.message).toContain("is the only working voice");
      expect(calls).toEqual([]);
    });

    it("allows uninstalling when no such provider is active, or the engine is not ready", async () => {
      const inactive = setup({
        entries: [localTts("ready")],
        activeProviderId: "twilio",
      });
      await callRouter({
        procedure: inactive.router.uninstallSpeechEntry,
        input: { entryId: "local-tts" },
        as: admin,
      });
      expect(inactive.calls).toEqual([{ uninstall: { entryId: "local-tts" } }]);
      const broken = setup({
        entries: [localTts("failed")],
        activeProviderId: "sip",
      });
      await callRouter({
        procedure: broken.router.uninstallSpeechEntry,
        input: { entryId: "local-tts" },
        as: admin,
      });
      expect(broken.calls).toEqual([{ uninstall: { entryId: "local-tts" } }]);
    });
  });
});

describe("voice choice, preview and pronunciations", () => {
  const voiceEntry = (
    over: Partial<SpeechLibraryEntryStatus> = {},
  ): SpeechLibraryEntryStatus => ({
    meta: {
      id: "voice-tts",
      name: "Voice TTS",
      kind: "tts",
      setup: "install",
      summary: "s",
      requirements: {
        cpuCores: 2,
        ramMb: 1200,
        diskMb: 110,
        gpu: "none",
        arches: ["x64"],
      },
      latency: "fast",
      languages: { kind: "tags", tags: ["en"] },
      cost: "Free",
      privacy: "local",
      pros: [],
      cons: [],
      licenses: [{ spdx: "Apache-2.0", scope: "model" }],
      installOnRequest: true,
    },
    installed: true,
    configured: true,
    installedAt: null,
    licenseAcknowledgedAt: null,
    licenseAcknowledgedBy: null,
    connection: null,
    settings: null,
    pods: [],
    downloadBytes: 1,
    onlyWithProviderName: null,
    packs: [],
    variants: [],
    files: [],
    speedRange: null,
    speed: 1,
    speedByLanguage: {},
    voices: [
      {
        id: "af_heart",
        label: "Heart",
        description: "d",
        language: "en-US",
        selected: false,
        speed: 1,
      },
      {
        id: "am_michael",
        label: "Michael",
        description: "d",
        language: "en-US",
        selected: true,
        speed: 1,
      },
    ],
    ...over,
  });

  it("chooses a voice through the library", async () => {
    const { router, calls } = setup();
    await callRouter({
      procedure: router.setSpeechVoice,
      input: { entryId: "voice-tts", voiceId: "af_heart" },
      as: admin,
    });
    expect(calls).toEqual([
      { setVoice: { entryId: "voice-tts", voiceId: "af_heart" } },
    ]);
  });

  it("saves a speed through the library", async () => {
    const { router, calls } = setup();
    await callRouter({
      procedure: router.setSpeechSpeed,
      input: { entryId: "voice-tts", voiceId: "af_heart", speed: 0.85 },
      as: admin,
    });
    expect(calls).toEqual([
      {
        setSpeed: { entryId: "voice-tts", voiceId: "af_heart", speed: 0.85 },
      },
    ]);
  });

  it("previews at a speed that is not saved yet, within the range only", async () => {
    const spoken: Array<{ speed?: number }> = [];
    const { router } = setup({
      entries: [voiceEntry({ speedRange: { min: 0.7, max: 1.3 } })],
      extra: {
        tts: {
          speaks: async () => true,
          synthesize: async () => {
            throw new Error("not used");
          },
          engineIdOfEntry: () => "test-plugin.voice-tts",
          synthesizeWith: async (args) => {
            spoken.push(args);
            return {
              audio: new Uint8Array(),
              format: "pcm_s16le_8k",
              durationMs: 0,
            };
          },
        },
      },
    });
    await callRouter({
      procedure: router.previewSpeech,
      input: { speed: 0.8 },
      as: admin,
    });
    expect(spoken.map((args) => args.speed)).toEqual([0.8]);
    const error = await callRouterError({
      procedure: router.previewSpeech,
      input: { speed: 3 },
      as: admin,
    });
    expect(error.message).toBe("Choose a speed between 70 % and 130 %.");
    expect(spoken).toHaveLength(1);
  });

  it("previews the selected voice with the sample sentence and returns a playable 8 kHz WAV", async () => {
    const spoken: unknown[] = [];
    const pcm = new Uint8Array(new Int16Array([100, -100, 200, -200]).buffer);
    const { router } = setup({
      entries: [voiceEntry()],
      extra: {
        tts: {
          speaks: async () => true,
          synthesize: async () => {
            throw new Error("not used");
          },
          engineIdOfEntry: ({ entryId }) => `test-plugin.${entryId}`,
          synthesizeWith: async (args) => {
            spoken.push(args);
            return { audio: pcm, format: "pcm_s16le_8k", durationMs: 1 };
          },
        },
      },
    });
    const result = await callRouter({
      procedure: router.previewSpeech,
      input: {},
      as: admin,
    });
    expect(spoken).toEqual([
      {
        entryId: "voice-tts",
        text: PREVIEW_SAMPLE,
        locale: "en",
        voice: "am_michael",
      },
    ]);
    expect(result.mimeType).toBe("audio/wav");
    expect(result.voiceId).toBe("am_michael");
    const wav = parseWavPcm16({
      wav: new Uint8Array(Buffer.from(result.audioBase64, "base64")),
    });
    expect(wav.sampleRate).toBe(8000);
    expect([...wav.samples]).toEqual([100, -100, 200, -200]);
  });

  it("previews a voice of another language with a sample and the locale of that language", async () => {
    const spoken: Array<{ text: string; locale: string; voice?: string }> = [];
    const { router } = setup({
      entries: [
        voiceEntry({
          voices: [
            {
              id: "ff_siwis",
              label: "Siwis",
              description: "d",
              language: "fr-FR",
              selected: true,
              speed: 1,
            },
          ],
        }),
      ],
      extra: {
        tts: {
          speaks: async () => true,
          synthesize: async () => {
            throw new Error("not used");
          },
          engineIdOfEntry: ({ entryId }) => `test-plugin.${entryId}`,
          synthesizeWith: async (args) => {
            spoken.push(args);
            return {
              audio: new Uint8Array(2),
              format: "pcm_s16le_8k",
              durationMs: 1,
            };
          },
        },
      },
    });
    await callRouter({ procedure: router.previewSpeech, input: {}, as: admin });
    expect(spoken[0]!.locale).toBe("fr");
    expect(spoken[0]!.text).toBe(PREVIEW_SAMPLES.fr!);
    expect(spoken[0]!.text).not.toBe(PREVIEW_SAMPLE);
  });

  it("previews another voice or text on request, and refuses a voice the model does not have", async () => {
    const spoken: unknown[] = [];
    const { router } = setup({
      entries: [voiceEntry()],
      extra: {
        tts: {
          speaks: async () => true,
          synthesize: async () => {
            throw new Error("not used");
          },
          engineIdOfEntry: ({ entryId }) => `test-plugin.${entryId}`,
          synthesizeWith: async (args) => {
            spoken.push(args);
            return {
              audio: new Uint8Array(2),
              format: "pcm_s16le_8k",
              durationMs: 1,
            };
          },
        },
      },
    });
    await callRouter({
      procedure: router.previewSpeech,
      input: { entryId: "voice-tts", voiceId: "af_heart", text: "Kubernetes" },
      as: admin,
    });
    expect(spoken).toEqual([
      {
        entryId: "voice-tts",
        text: "Kubernetes",
        locale: "en",
        voice: "af_heart",
      },
    ]);
    expect(
      await callRouterError({
        procedure: router.previewSpeech,
        input: { entryId: "voice-tts", voiceId: "nobody" },
        as: admin,
      }),
    ).toMatchObject({ code: "BAD_REQUEST" });
  });

  it("asks to install a voice first, and turns an engine failure into a message", async () => {
    const none = setup({ entries: [voiceEntry({ installed: false })] });
    expect(
      await callRouterError({
        procedure: none.router.previewSpeech,
        input: {},
        as: admin,
      }),
    ).toMatchObject({ code: "PRECONDITION_FAILED" });
    const failing = setup({
      entries: [voiceEntry()],
      extra: {
        tts: {
          speaks: async () => true,
          synthesize: async () => {
            throw new Error("not used");
          },
          engineIdOfEntry: ({ entryId }) => `test-plugin.${entryId}`,
          synthesizeWith: async () => {
            throw new Error("Voice TTS is not installed on this server");
          },
        },
      },
    });
    expect(
      await callRouterError({
        procedure: failing.router.previewSpeech,
        input: {},
        as: admin,
      }),
    ).toMatchObject({
      code: "PRECONDITION_FAILED",
      message: "Voice TTS is not installed on this server",
    });
  });

  it("says a voice is on its way while this server still fetches it", async () => {
    const entry = voiceEntry();
    const starting = setup({
      entries: [
        {
          ...entry,
          pods: [
            {
              label: "a",
              thisServer: true,
              state: "installing",
              meetsRequirements: true,
              requirementIssues: [],
            },
          ],
        },
      ],
      extra: {
        tts: {
          speaks: async () => true,
          synthesize: async () => {
            throw new Error("not used");
          },
          engineIdOfEntry: ({ entryId }) => `test-plugin.${entryId}`,
          synthesizeWith: async () => {
            throw new Error("Voice TTS is not installed on this server");
          },
        },
      },
    });
    expect(
      await callRouterError({
        procedure: starting.router.previewSpeech,
        input: {},
        as: admin,
      }),
    ).toMatchObject({
      code: "PRECONDITION_FAILED",
      message: VOICE_PREPARING_REASON,
    });
  });

  it("manages pronunciations through the service and renders the flow again after a flow change", async () => {
    const seen: unknown[] = [];
    const entry = {
      id: "p1",
      word: "Grafana",
      kind: "respelling" as const,
      value: "gra fah na",
      createdAt: "2026-12-18T00:00:00.000Z",
    };
    const { router } = setup({
      extra: {
        pronunciations: {
          list: async () => ({ custom: [entry], builtIn: [] }),
          add: async ({ input }) => (seen.push({ add: input }), entry),
          update: async ({ id, input }) => (
            seen.push({ update: { id, input } }),
            entry
          ),
          remove: async ({ id }) => void seen.push({ remove: id }),
          overrides: async () => [],
        },
      },
    });
    expect(
      (
        await callRouter({
          procedure: router.listPronunciations,
          input: undefined,
          as: admin,
        })
      ).custom,
    ).toEqual([entry]);
    await callRouter({
      procedure: router.addPronunciation,
      input: { word: "Grafana", kind: "respelling", value: "gra fah na" },
      as: admin,
    });
    await callRouter({
      procedure: router.updatePronunciation,
      input: { id: "p1", word: "Grafana", kind: "ipa", value: "x" },
      as: admin,
    });
    await callRouter({
      procedure: router.deletePronunciation,
      input: { id: "p1" },
      as: admin,
    });
    expect(seen).toEqual([
      { add: { word: "Grafana", kind: "respelling", value: "gra fah na" } },
      {
        update: {
          id: "p1",
          input: { word: "Grafana", kind: "ipa", value: "x" },
        },
      },
      { remove: "p1" },
    ]);
    // A flow manager (no provider rule) cannot touch them.
    expect(
      await callRouterError({
        procedure: router.listPronunciations,
        input: undefined,
        as: operator,
      }),
    ).toMatchObject({ code: "FORBIDDEN" });
    expect(
      await callRouterError({
        procedure: router.previewSpeech,
        input: {},
        as: operator,
      }),
    ).toMatchObject({ code: "FORBIDDEN" });
  });

  it("rejects a word that is not a single word and an over-long respelling", async () => {
    const { router } = setup();
    for (const input of [
      { word: "two words", kind: "respelling", value: "x" },
      { word: "", kind: "ipa", value: "x" },
      { word: "<script>", kind: "respelling", value: "x" },
      { word: "ok", kind: "respelling", value: "x".repeat(121) },
    ] as const) {
      expect(
        await callRouterError({
          procedure: router.addPronunciation,
          input,
          as: admin,
        }),
      ).toBeDefined();
    }
  });
});

describe("testProviderConnection", () => {
  const provider = (test: unknown) => ({
    id: "voice-sip.sip",
    label: "SIP",
    testConnection: test,
  });

  it("runs the provider's own check with its resolved config and always answers with a result", async () => {
    const seen: unknown[] = [];
    const { router } = setup({
      extra: {
        providers: {
          get: () =>
            provider(
              async (args: unknown) => (
                seen.push(args),
                { ok: true, message: "Trunk reachable" }
              ),
            ),
        } as never,
        providerConfig: { resolve: async () => ({ host: "pbx" }) } as never,
      },
    });
    const result = await callRouter({
      procedure: router.testProviderConnection,
      input: { providerId: "voice-sip.sip" },
      as: admin,
    });
    expect(result).toMatchObject({ ok: true, message: "Trunk reachable" });
    expect(seen).toEqual([{ config: { host: "pbx" }, to: "" }]);
  });

  it("turns a throwing check into a failed result, not a server error", async () => {
    const { router } = setup({
      extra: {
        providers: {
          get: () =>
            provider(async () => {
              throw new Error("connection refused");
            }),
        } as never,
        providerConfig: { resolve: async () => ({}) } as never,
      },
    });
    const result = await callRouter({
      procedure: router.testProviderConnection,
      input: { providerId: "voice-sip.sip" },
      as: admin,
    });
    expect(result).toMatchObject({ ok: false, message: "connection refused" });
  });

  it("refuses a provider without a check", async () => {
    const { router } = setup({
      extra: { providers: { get: () => provider(undefined) } as never },
    });
    expect(
      await callRouterError({
        procedure: router.testProviderConnection,
        input: { providerId: "voice-sip.sip" },
        as: admin,
      }),
    ).toMatchObject({ code: "BAD_REQUEST" });
  });
});

describe("calls in another language", () => {
  const germanOnlyEnglishVoice: Partial<VoiceRouterDeps> = {
    tts: {
      speaks: async ({ locale }: { locale: string }) => locale === "en",
    } as never,
    calls: {
      lastTestCallAt: async () => undefined,
      requestCall: async () => ({ callId: "c" }),
    } as never,
    rpcClientAsUser: async () =>
      ({
        forPlugin: () => ({
          getUserDeliveryChannels: async () => [
            {
              strategyId: "voice.voice",
              contact: "+4915123456789",
              userConfig: { phoneNumber: "+4915123456789" },
            },
          ],
        }),
      }) as never,
  };

  it("says which languages a voice speaks and speech recognition understands", async () => {
    const { router } = setup({
      extra: {
        ...germanOnlyEnglishVoice,
        speech: {
          status: async (args?: { locale?: string }) => ({
            available: args?.locale !== "de",
            engineId: null,
            reason: "no model",
          }),
          conversationEngine: () => engine,
        } as never,
      },
    });
    const status = await callRouter({
      procedure: router.getVoiceStatus,
      input: undefined,
      as: admin,
    });
    expect(status).toMatchObject({
      languages: [
        { language: "en", voice: true, recognition: true },
        { language: "de", voice: false, recognition: false },
      ],
    });
  });

  it("refuses a test call in a language no installed voice speaks, and places an English one", async () => {
    const { router } = setup({
      activeProviderId: "sip",
      extra: germanOnlyEnglishVoice,
    });
    const error = await callRouterError({
      procedure: router.testCall,
      input: { language: "de", graph: defaultCallFlowGraph({ language: "de" }) },
      as: admin,
    });
    expect(error).toMatchObject({ code: "PRECONDITION_FAILED" });
    expect(error.message).toContain("No installed voice speaks German");
    await expect(
      callRouter({
        procedure: router.testCall,
        input: { language: "en", graph: defaultCallFlowGraph() },
        as: admin,
      }),
    ).resolves.toMatchObject({ callId: "c" });
  });
});
