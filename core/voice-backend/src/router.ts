import { ORPCError } from "@orpc/server";
import {
  compareRegistryEntries,
  extractErrorMessage,
  resolveText,
  runConnectionTest,
} from "@checkstack/common";
import {
  emitResourceLifecycle,
  implementContract,
  readScopeOf,
  type ContractRouter,
} from "@checkstack/backend-api";
import { NotificationApi } from "@checkstack/notification-common";
import type { RpcClient, RpcContext } from "@checkstack/backend-api";
import {
  assertSettingsSecretUse,
  type AuthorizeSettings,
} from "@checkstack/secrets-backend-api";
import {
  flowNodeTypeInfoOf,
  previewCallScript,
  validateFlowGraph,
  type CallConversationEngine,
  type FlowNodeRegistry,
} from "@checkstack/voice-backend-api";
import {
  evaluateSpeechReadiness,
  evaluateSpeechUninstall,
  FLOW_LANGUAGE_LABELS,
  FLOW_LANGUAGES,
  speedProblem,
  voiceContract,
  voiceResourceTypes,
  type VoiceStatus,
} from "@checkstack/voice-common";
import { buildTestVariables, isDialable, normalizeAddress } from "./call-variables";
import {
  canReadCall,
  testCallCoolingDown,
  toCallRecord,
  type CallService,
} from "./call-service";
import type { FlowService } from "./flow-service";
import type { ProviderConfigService } from "./provider-config";
import type { ProviderRegistry } from "./provider-registry";
import type { ProviderMonitor } from "./provider-monitor";
import type { PhoneConnectionTestOutcome } from "@checkstack/voice-backend-api";
import { previewComposedText } from "./compose";
import type { AssistantSettingsService } from "./assistant-settings";
import type { SpeechStatus } from "./speech-service";
import type { TtsService, TtsStatus } from "./tts-service";
import type { PronunciationService } from "./tts/pronunciation-service";
import { wavFromPcm16 } from "./tts/wav";
import { previewFillers } from "./call-fillers";
import { createGate } from "./speech-service";
import { tryConversationTurn } from "./try-conversation";
import type { CalleeTimeZone } from "./call-context";
import { VOICE_STRATEGY_QUALIFIED_ID } from "./strategy";
import type { SpeechLibraryService } from "./library/library-service";

const os = implementContract(voiceContract);

export interface VoiceRouterDeps {
  flows: FlowService;
  /** The installed flow node types: the editor's palette, and what validates and previews a draft. */
  flowNodes: FlowNodeRegistry;
  calls: CallService;
  providers: ProviderRegistry;
  providerConfig: ProviderConfigService;
  monitor: Pick<ProviderMonitor, "observe" | "status">;
  /** Check the active provider soon: its settings changed. */
  recheckProvider: () => Promise<void>;
  ttsStatus: () => Promise<TtsStatus>;
  speech: {
    status: (args?: { locale?: string }) => Promise<SpeechStatus>;
    conversationEngine: () => CallConversationEngine | undefined;
  };
  /** The speech provider library (install, connect, defaults). */
  library: SpeechLibraryService;
  /** Text to speech, for the voice preview. */
  tts: Pick<
    TtsService,
    "synthesize" | "synthesizeWith" | "engineIdOfEntry" | "speaks"
  >;
  pronunciations: PronunciationService;
  /** Background rendering of the fixed prompts of a flow. */
  prerender: {
    flow(args: { flowId: string }): Promise<void>;
    forget(args: { flowId: string }): Promise<void>;
  };
  assistantSettings: AssistantSettingsService;
  rpcClientAsUser: (args: { userId: string }) => Promise<RpcClient>;
  instanceName: () => string;
  now?: () => Date;
  /** The zone a person saved, to tell them local times. */
  calleeTimeZone: CalleeTimeZone;
}

/** What the caller saved for the voice channel: their number and time zone. */
export async function savedChannel({
  rpcClientAsUser,
  userId,
}: {
  rpcClientAsUser: VoiceRouterDeps["rpcClientAsUser"];
  userId: string;
}): Promise<{ number: string | undefined; timeZone: string | undefined }> {
  const client = await rpcClientAsUser({ userId: userId });
  const channels = await client
    .forPlugin(NotificationApi)
    .getUserDeliveryChannels();
  const channel = channels.find(
    (c) => c.strategyId === VOICE_STRATEGY_QUALIFIED_ID,
  );
  const number = channel?.userConfig?.phoneNumber;
  // Stored as typed ("+49 151 2345678"); dial the normalized form.
  const timeZone = channel?.userConfig?.timeZone;
  return {
    number:
      typeof number === "string" && number.trim() !== ""
        ? normalizeAddress({ address: number })
        : undefined,
    timeZone: typeof timeZone === "string" ? timeZone : undefined,
  };
}

/** Per flow language, whether calls can speak it and understand it. */
function languageSupport({
  tts,
  speech,
}: {
  tts: VoiceRouterDeps["tts"];
  speech: VoiceRouterDeps["speech"];
}): Promise<VoiceStatus["languages"]> {
  return Promise.all(
    FLOW_LANGUAGES.map(async (language) => {
      const [voice, recognition] = await Promise.all([
        tts.speaks({ locale: language }),
        speech.status({ locale: language }),
      ]);
      return { language, voice, recognition: recognition.available };
    }),
  );
}

export const RECOGNITION_INSTALLING_REASON =
  "Speech recognition is being installed. It is ready in a few minutes.";

export const VOICE_PREPARING_REASON =
  "This voice is still being prepared on this server. Try again in a moment.";

/** Whether an installed entry is not on this server yet: it was just installed, or the server just started. */
function isPreparingHere({
  entry,
}: {
  entry: Awaited<
    ReturnType<VoiceRouterDeps["library"]["list"]>
  >["entries"][number];
}): boolean {
  return (
    entry.meta.setup === "install" &&
    entry.installed &&
    entry.pods.some(
      (pod) =>
        pod.thisServer && pod.state !== "ready" && pod.state !== "failed",
    )
  );
}

/** Whether a speech recognition model was chosen and is not yet on this server. */
async function isInstallingRecognition({
  library,
}: {
  library: VoiceRouterDeps["library"];
}): Promise<boolean> {
  const { entries } = await library.list();
  return entries.some(
    (entry) => entry.meta.kind !== "tts" && isPreparingHere({ entry }),
  );
}

async function speechStatusOf({
  speech,
  assistantSettings,
  library,
}: {
  speech: VoiceRouterDeps["speech"];
  assistantSettings: AssistantSettingsService;
  library: VoiceRouterDeps["library"];
}): Promise<VoiceStatus["speech"]> {
  const recognition = await speech.status();
  const assistant = await assistantSettings.view();
  return {
    recognition: recognition.available
      ? { available: true }
      : {
          available: false,
          // Without this the reason of the first engine in line is given, such
          // as a speech server nobody connected, while a model is downloading.
          reason: (await isInstallingRecognition({ library }))
            ? RECOGNITION_INSTALLING_REASON
            : recognition.reason,
        },
    assistant: { available: assistant.available },
  };
}

function callerId({
  context,
}: {
  context: { user?: { type: string; id?: string } };
}): string {
  const user = context.user;
  if (!user || user.type !== "user" || !user.id) {
    throw new ORPCError("FORBIDDEN", {
      message: "Only a signed-in person can place a test call.",
    });
  }
  return user.id;
}

const testCallTooSoon = () =>
  new ORPCError("TOO_MANY_REQUESTS", {
    message:
      "A test call was just placed. Wait half a minute before the next one.",
  });

/** What the caller may do with secrets in the settings called `what`. */
const secretUseOf =
  ({
    what,
    context,
  }: {
    what: string;
    context: RpcContext;
  }): AuthorizeSettings =>
  (change) =>
    assertSettingsSecretUse({ ...change, context, what });

/** The sentence a voice preview speaks: a date, a time and a key prompt, the things calls get wrong first. */
export const PREVIEW_SAMPLE =
  "Checkstack alert. The payments API is down in production since 14:32. Press 1 to acknowledge, or press 2 to escalate.";

/** The same alert in the other languages a model voice may speak, so a preview is heard in the voice's own language. */
export const PREVIEW_SAMPLES: Record<string, string> = {
  de: "Checkstack-Alarm: Die Prüfung ist fehlgeschlagen. Drücken Sie die 1 zum Bestätigen.",
  es: "Alerta de Checkstack. La API de pagos está caída en producción desde las 14:32. Pulse 1 para confirmar o 2 para escalar.",
  fr: "Alerte Checkstack. L'API de paiement est en panne en production depuis 14h32. Appuyez sur 1 pour acquitter ou sur 2 pour escalader.",
  it: "Allarme Checkstack. L'API dei pagamenti non funziona in produzione dalle 14:32. Premi 1 per confermare o 2 per escalare.",
  pt: "Alerta do Checkstack. A API de pagamentos está fora do ar em produção desde as 14:32. Pressione 1 para confirmar ou 2 para escalar.",
  hi: "चेकस्टैक अलर्ट। पेमेंट एपीआई 14:32 से प्रोडक्शन में बंद है। स्वीकार करने के लिए 1 दबाएं, या आगे बढ़ाने के लिए 2 दबाएं।",
};

/** The language of a voice (`fr-FR` -> `fr`), or `en` when the voice states none. */
export function previewLanguageOf({
  language,
}: {
  language: string | null | undefined;
}): string {
  return (language ?? "en").split("-")[0]!.toLowerCase();
}

export function createVoiceRouter(
  deps: VoiceRouterDeps,
): Omit<
  ContractRouter<typeof voiceContract>,
  // Implemented by `registerSettings`.
  | "getCallRetentionSettings"
  | "setCallRetentionSettings"
  | "getCallSoundSettings"
  | "setCallSoundSettings"
> {
  const { flows, calls, providers, providerConfig } = deps;
  const usesPlatformSpeech = (providerId: string | undefined): boolean =>
    providerId !== undefined &&
    providers.get(providerId)?.capabilities?.usesPlatformSpeech === true;
  const clock = deps.now ?? (() => new Date());
  /** The zone of a person trying something out, found as for their calls. */
  const timeZoneOfCaller = async ({ userId }: { userId: string }) => {
    // Not being able to read their channel only leaves out that one source.
    const channel = await savedChannel({
      rpcClientAsUser: deps.rpcClientAsUser,
      userId,
    }).catch(() => {});
    return deps.calleeTimeZone({
      userId,
      channelTimeZone: channel?.timeZone,
    });
  };
  // A preview costs CPU seconds on this server: one at a time, a couple may wait.
  /** Who has a conversation turn running on this pod. */
  const trying = new Set<string>();
  const previewGate = createGate({ limit: 1, queue: 2 });

  return os.router({
    listCallFlows: os.listCallFlows.handler(async ({ context }) => ({
      flows: await flows.list({ scope: readScopeOf({ context }) }),
    })),

    getCallFlow: os.getCallFlow.handler(async ({ input }) =>
      flows.get({ id: input.id }),
    ),

    createCallFlow: os.createCallFlow.handler(async ({ input, context }) => {
      // The flow row(s) and both outbox events are ONE transaction.
      const { flow: created } = await flows.createDetailed({
        input,
        onWritten: async ({ tx, flow, demotedIds }) => {
          await emitResourceLifecycle({
            emitHook: context.emitHook,
            event: "created",
            resourceType: voiceResourceTypes.callFlow,
            ids: [flow.id],
            tx,
          });
          await emitResourceLifecycle({
            emitHook: context.emitHook,
            event: "updated",
            resourceType: voiceResourceTypes.callFlow,
            ids: demotedIds,
            changedFields: ["isDefault"],
            tx,
          });
        },
      });
      await deps.prerender.flow({ flowId: created.id }).catch(() => {});
      return created;
    }),

    updateCallFlow: os.updateCallFlow.handler(async ({ input, context }) => {
      const { flow: updated } = await flows.updateDetailed({
        input,
        onWritten: async ({ tx, flow, demotedIds }) => {
          await emitResourceLifecycle({
            emitHook: context.emitHook,
            event: "updated",
            resourceType: voiceResourceTypes.callFlow,
            ids: [flow.id],
            changedFields: (["name", "graph", "isDefault"] as const).filter(
              (field) => input[field] !== undefined,
            ),
            tx,
          });
          await emitResourceLifecycle({
            emitHook: context.emitHook,
            event: "updated",
            resourceType: voiceResourceTypes.callFlow,
            ids: demotedIds,
            changedFields: ["isDefault"],
            tx,
          });
        },
      });
      await deps.prerender.flow({ flowId: updated.id }).catch(() => {});
      return updated;
    }),

    deleteCallFlow: os.deleteCallFlow.handler(async ({ input, context }) => {
      await flows.remove({
        id: input.id,
        onRemoved: async ({ tx }) => {
          await emitResourceLifecycle({
            emitHook: context.emitHook,
            event: "deleted",
            resourceType: voiceResourceTypes.callFlow,
            ids: [input.id],
            tx,
          });
        },
      });
      await deps.prerender.forget({ flowId: input.id }).catch(() => {});
      return { success: true };
    }),

    listFlowNodeTypes: os.listFlowNodeTypes.handler(async () => ({
      nodeTypes: deps.flowNodes
        .entries()
        .map((entry) => flowNodeTypeInfoOf({ entry })),
    })),

    validateFlow: os.validateFlow.handler(async ({ input }) =>
      validateFlowGraph({
        graph: input.graph,
        nodes: deps.flowNodes,
        language: input.language,
      }),
    ),

    previewFlow: os.previewFlow.handler(async ({ input }) => ({
      lines: await previewCallScript({
        flow: { id: "draft", graph: input.graph },
        locale: input.locale,
        nodes: deps.flowNodes,
      }),
    })),

    listProviders: os.listProviders.handler(async () => {
      const activeId = await providerConfig.getActiveId();
      return {
        providers: await Promise.all(
          providers.list().toSorted(compareRegistryEntries).map(async (provider) => ({
            id: provider.id,
            displayName: resolveText(provider.label),
            active: provider.id === activeId,
            configured: await providerConfig.isConfigured({
              providerId: provider.id,
            }),
            supportsTest: provider.testConnection !== undefined,
            usesPlatformSpeech:
              provider.capabilities?.usesPlatformSpeech === true,
          })),
        ),
      };
    }),

    getProviderConfig: os.getProviderConfig.handler(async ({ input }) =>
      providerConfig.view({ providerId: input.providerId }),
    ),

    setProviderConfig: os.setProviderConfig.handler(async ({ input, context }) => {
      const label = providers.get(input.providerId)?.label ?? "Phone provider";
      await providerConfig.save({
        providerId: input.providerId,
        input: input.config,
        authorize: secretUseOf({
          what: `${resolveText(label)} settings`,
          context,
        }),
      });
      await deps.recheckProvider();
      return { success: true };
    }),

    getProviderHealth: os.getProviderHealth.handler(async () => {
      const status = await deps.monitor.status();
      return status
        ? { broken: { ...status, since: status.since.toISOString() } }
        : {};
    }),

    setActiveProvider: os.setActiveProvider.handler(async ({ input }) => {
      // A provider on which Checkstack speaks (SIP) is useless without a voice: no engine is
      // vendored, so one must be installed or connected first. Own-speech providers (Twilio) need none.
      if (
        providers.get(input.providerId)?.capabilities?.usesPlatformSpeech ===
        true
      ) {
        const { entries } = await deps.library.list();
        const readiness = evaluateSpeechReadiness({ entries });
        if (!readiness.canActivate) {
          throw new ORPCError("BAD_REQUEST", { message: readiness.message });
        }
      }
      await providerConfig.setActive({ providerId: input.providerId });
      await deps.recheckProvider();
      return { success: true };
    }),

    testProviderConnection: os.testProviderConnection.handler(
      async ({ input, context }) => {
        const provider = providers.get(input.providerId);
        if (!provider)
          throw new ORPCError("NOT_FOUND", {
            message: "This phone provider is not installed.",
          });
        const { testConnection: test } = provider;
        if (!test)
          throw new ORPCError("BAD_REQUEST", {
            message: `${resolveText(provider.label)} has no connection check.`,
          });
        const runTest = async ({ to }: { to: string }) => {
          const at = clock();
          const ran: { outcome?: PhoneConnectionTestOutcome } = {};
          const result = await runConnectionTest({
            test: async () => {
              ran.outcome = await test.call(provider, {
                config: await providerConfig.resolve({
                  providerId: provider.id,
                }),
                to,
              });
              return ran.outcome;
            },
          });
          // A test an administrator runs says how the provider is doing.
          const { outcome } = ran;
          if (outcome) {
            // The test answers even when this cannot be recorded.
            await deps.monitor.observe({
              providerId: provider.id,
              observation: {
                at,
                ...(outcome.ok
                  ? {
                      source: to === "" ? "check" : "call",
                      ok: true,
                      checked: outcome.checked,
                    }
                  : {
                      source: to === "" ? "check" : "call",
                      ok: false,
                      failure: outcome.failure,
                      ...(to === "" ? {} : { destination: to }),
                    }),
              },
            }).catch(() => {
              // The next call or scheduled check says it again.
            });
          }
          return result;
        };
        const to = normalizeAddress({ address: input.to ?? "" });
        if (to === "") return runTest({ to });
        // With a number the check is a real call: the same limits as a test call.
        if (!isDialable({ address: to })) {
          throw new ORPCError("BAD_REQUEST", {
            message:
              "The number must be in international form (+491512345678) or a sip: address.",
          });
        }
        const callId = await calls.startProviderTest({
          userId: callerId({ context }),
          providerId: provider.id,
          to,
          now: clock(),
        });
        if (!callId) throw testCallTooSoon();
        const result = await runTest({ to });
        await calls.finishProviderTest({ callId, result });
        return result;
      },
    ),

    getVoiceStatus: os.getVoiceStatus.handler(
      async ({ context }): Promise<VoiceStatus> => {
        const userId = callerId({ context });
        const tts = await deps.ttsStatus();
        const activeId = await providerConfig.getActiveId();
        const ownChannel = await savedChannel({
          rpcClientAsUser: deps.rpcClientAsUser,
          userId,
        });
        return {
          tts: tts.available
            ? { available: true, engineId: tts.engineId }
            : { available: false, engineId: tts.engineId, reason: tts.reason },
          activeProviderId: activeId ?? null,
          activeProviderUsesPlatformSpeech: usesPlatformSpeech(activeId),
          hasPhoneNumber:
            ownChannel.number !== undefined,
          speech: await speechStatusOf({
            speech: deps.speech,
            assistantSettings: deps.assistantSettings,
            library: deps.library,
          }),
          languages: await languageSupport({
            tts: deps.tts,
            speech: deps.speech,
          }),
        };
      },
    ),

    getSpeechLibrary: os.getSpeechLibrary.handler(async () =>
      deps.library.list(),
    ),

    installSpeechEntry: os.installSpeechEntry.handler(
      async ({ input, context }) => {
        await deps.library.install({
          entryId: input.entryId,
          userId: callerId({ context }),
          acknowledgeLicense: input.acknowledgeLicense,
          variantId: input.variantId,
          packIds: input.packIds,
        });
        return { success: true };
      },
    ),

    uninstallSpeechEntry: os.uninstallSpeechEntry.handler(async ({ input }) => {
      // Blocked (not just warned) when this is the last working voice of an active call provider.
      const activeId = await providerConfig.getActiveId();
      const { entries } = await deps.library.list();
      // Removing some of an entry's packs leaves it in place.
      const packs = entries.find((entry) => entry.meta.id === input.entryId)
        ?.packs;
      const removesAll =
        input.packIds === undefined ||
        !(packs ?? []).some(
          (pack) => pack.installed && !input.packIds?.includes(pack.id),
        );
      const decision = evaluateSpeechUninstall({
        entries,
        entryId: input.entryId,
        activeProviderUsesPlatformSpeech:
          removesAll && usesPlatformSpeech(activeId),
      });
      if (!decision.allowed)
        throw new ORPCError("BAD_REQUEST", {
          message: decision.message ?? "This engine is still needed.",
        });
      await deps.library.uninstall({
        entryId: input.entryId,
        packIds: input.packIds,
      });
      return { success: true };
    }),

    configureSpeechServer: os.configureSpeechServer.handler(
      async ({ input, context }) => {
        await deps.library.configureRemote({
          entryId: input.entryId,
          userId: callerId({ context }),
          settings: {
            baseUrl: input.baseUrl,
            model: input.model,
            voice: input.voice,
            apiKeySecretName: input.apiKeySecretId,
          },
          authorize: secretUseOf({ what: "Speech server settings", context }),
        });
        return { success: true };
      },
    ),

    testSpeechServer: os.testSpeechServer.handler(async ({ input, context }) =>
      deps.library.testRemote({
        entryId: input.entryId,
        settings: {
          ...(input.baseUrl === undefined ? {} : { baseUrl: input.baseUrl }),
          ...(input.model === undefined ? {} : { model: input.model }),
          ...(input.voice === undefined ? {} : { voice: input.voice }),
          ...(input.apiKeySecretId === undefined
            ? {}
            : { apiKeySecretName: input.apiKeySecretId }),
        },
        authorize: secretUseOf({ what: "Speech server settings", context }),
      }),
    ),

    setSpeechDefaults: os.setSpeechDefaults.handler(async ({ input }) => {
      await deps.library.setPreferences({ tts: input.tts, stt: input.stt });
      return { success: true };
    }),

    setSpeechSpeed: os.setSpeechSpeed.handler(async ({ input }) => {
      await deps.library.setSpeed(input);
      return { success: true };
    }),

    setSpeechVoice: os.setSpeechVoice.handler(async ({ input }) => {
      await deps.library.setVoice({
        entryId: input.entryId,
        voiceId: input.voiceId,
      });
      return { success: true };
    }),

    previewSpeech: os.previewSpeech.handler(async ({ input }) => {
      const { entries } = await deps.library.list();
      const entryId =
        input.entryId ??
        entries.find(
          (entry) =>
            entry.meta.kind !== "stt" &&
            entry.installed &&
            entry.meta.setup === "install",
        )?.meta.id;
      const entry = entries.find((candidate) => candidate.meta.id === entryId);
      if (!entry || entry.meta.kind === "stt" || !entry.installed) {
        throw new ORPCError("PRECONDITION_FAILED", {
          message: "Install a voice first, then preview it.",
        });
      }
      const voiceId =
        input.voiceId ?? entry.voices.find((voice) => voice.selected)?.id;
      if (
        input.voiceId !== undefined &&
        !entry.voices.some((voice) => voice.id === input.voiceId)
      ) {
        throw new ORPCError("BAD_REQUEST", {
          message: `"${entry.meta.name}" has no voice "${input.voiceId}".`,
        });
      }
      if (input.speed !== undefined) {
        const problem = speedProblem({
          name: entry.meta.name,
          range: entry.speedRange,
          speed: input.speed,
        });
        if (problem) {
          throw new ORPCError("BAD_REQUEST", { message: problem });
        }
      }
      const voiceLanguage = previewLanguageOf({
        language: entry.voices.find((voice) => voice.id === voiceId)?.language,
      });
      const text =
        input.text ?? PREVIEW_SAMPLES[voiceLanguage] ?? PREVIEW_SAMPLE;
      const started = performance.now();
      const outcome = await previewGate.run(async () => {
        try {
          return await deps.tts.synthesizeWith({
            entryId: entry.meta.id,
            text,
            locale: voiceLanguage,
            ...(voiceId === undefined ? {} : { voice: voiceId }),
            ...(input.speed === undefined ? {} : { speed: input.speed }),
          });
        } catch (error) {
          // The engine only knows that its files are missing, not that they are on the way.
          throw new ORPCError("PRECONDITION_FAILED", {
            message: isPreparingHere({ entry })
              ? VOICE_PREPARING_REASON
              : extractErrorMessage(error),
          });
        }
      });
      if (!outcome.ran) {
        throw new ORPCError("TOO_MANY_REQUESTS", {
          message: "Another preview is running. Try again in a few seconds.",
        });
      }
      const spoken = outcome.value;
      const pcm = spoken.format === "pcm_s16le_8k" ? spoken.audio : undefined;
      if (!pcm)
        throw new ORPCError("INTERNAL_SERVER_ERROR", {
          message: "The voice returned audio the preview cannot play.",
        });
      return {
        audioBase64: Buffer.from(
          wavFromPcm16({ pcm, sampleRate: 8000 }),
        ).toString("base64"),
        mimeType: "audio/wav" as const,
        durationMs: spoken.durationMs,
        synthMs: Math.round(performance.now() - started),
        engineId:
          deps.tts.engineIdOfEntry({ entryId: entry.meta.id }) ?? entry.meta.id,
        voiceId: voiceId ?? null,
        text,
      };
    }),

    previewFillerPhrases: os.previewFillerPhrases.handler(async ({ input }) => {
      if (!(await deps.tts.speaks({ locale: input.language }))) {
        throw new ORPCError("PRECONDITION_FAILED", {
          message: "Install a voice for this language first.",
        });
      }
      const outcome = await previewGate.run(async () => {
        try {
          return await previewFillers({
            tts: deps.tts,
            language: input.language,
          });
        } catch (error) {
          throw new ORPCError("PRECONDITION_FAILED", {
            message: extractErrorMessage(error),
          });
        }
      });
      if (!outcome.ran) {
        throw new ORPCError("TOO_MANY_REQUESTS", {
          message: "Another preview is running. Try again in a few seconds.",
        });
      }
      if (!outcome.value) {
        throw new ORPCError("PRECONDITION_FAILED", {
          message: "Calls have no short phrases in this language.",
        });
      }
      return outcome.value;
    }),

    listPronunciations: os.listPronunciations.handler(async () =>
      deps.pronunciations.list(),
    ),

    addPronunciation: os.addPronunciation.handler(async ({ input }) =>
      deps.pronunciations.add({ input }),
    ),

    updatePronunciation: os.updatePronunciation.handler(async ({ input }) => {
      const { id, ...rest } = input;
      return deps.pronunciations.update({ id, input: rest });
    }),

    deletePronunciation: os.deletePronunciation.handler(async ({ input }) => {
      await deps.pronunciations.remove({ id: input.id });
      return { success: true };
    }),

    getAssistantSettings: os.getAssistantSettings.handler(async () =>
      deps.assistantSettings.view(),
    ),

    setAssistantSettings: os.setAssistantSettings.handler(async ({ input }) => {
      try {
        return await deps.assistantSettings.save({
          connectionId: input.connectionId,
        });
      } catch (error) {
        throw new ORPCError("BAD_REQUEST", {
          message: extractErrorMessage(error),
        });
      }
    }),

    previewAssistantText: os.previewAssistantText.handler(
      async ({ input, context }) =>
        previewComposedText({
          engine: deps.speech.conversationEngine(),
          connectionId: await deps.assistantSettings.connectionId(),
          budgetMs:
            input.budgetSeconds === undefined
              ? undefined
              : input.budgetSeconds * 1000,
          instruction: input.instruction,
          fallback: input.fallback,
          maxWords: input.maxWords,
          variables: input.variables,
          locale: input.language ?? "en",
          calleeUserId: callerId({ context }),
          timeZone: await timeZoneOfCaller({
            userId: callerId({ context }),
          }),
        }),
    ),

    tryConversation: os.tryConversation.handler(async ({ input, context }) => {
      const userId = callerId({ context });
      // One turn per person at a time on this pod; cost is bounded by the
      // connection's spend cap and the tool budget, which all pods share.
      if (trying.has(userId)) {
        throw new ORPCError("TOO_MANY_REQUESTS", {
          message: "Your previous turn is still being answered.",
        });
      }
      trying.add(userId);
      try {
        return await tryConversationTurn({
          input,
          nodes: deps.flowNodes,
          engine: () => deps.speech.conversationEngine(),
          connectionId: () => deps.assistantSettings.connectionId(),
          userId,
          timeZone: () => timeZoneOfCaller({ userId }),
        });
      } finally {
        trying.delete(userId);
      }
    }),

    testCall: os.testCall.handler(async ({ input, context }) => {
      const userId = callerId({ context });
      const now = clock();
      if (
        testCallCoolingDown({
          lastCallAt: await calls.lastTestCallAt({ userId }),
          now,
        })
      ) {
        throw testCallTooSoon();
      }
      // The destination is ALWAYS the caller's own saved number.
      const { number: to, timeZone: channelTimeZone } = await savedChannel({
        rpcClientAsUser: deps.rpcClientAsUser,
        userId,
      });
      if (!to) {
        throw new ORPCError("PRECONDITION_FAILED", {
          message:
            "Save your phone number first: Settings > Personal > Notification settings.",
        });
      }
      const language = input.language ?? "en";
      // A foreign voice reading the flow would be the mix of languages the call must not have.
      if (
        language !== "en" &&
        usesPlatformSpeech(
          input.providerId ?? (await providerConfig.getActiveId()),
        ) &&
        !(await deps.tts.speaks({ locale: language }))
      ) {
        throw new ORPCError("PRECONDITION_FAILED", {
          message: `No installed voice speaks ${FLOW_LANGUAGE_LABELS[language]}. Install one under Voices in the voice call settings, then test the call again.`,
        });
      }
      return calls.requestCall({
        userId,
        to,
        language,
        graph: input.graph,
        providerId: input.providerId,
        // A chosen problem is talked about like on a real call; the lookups
        // behind its ids run as the caller, who is also the one called.
        variables: {
          ...buildTestVariables({
            instanceName: deps.instanceName(),
            graph: input.graph,
          }),
          ...input.variables,
        },
        context: {
          ...(input.facts ? { facts: input.facts } : {}),
          ...(channelTimeZone ? { channelTimeZone } : {}),
        },
      });
    }),

    getCall: os.getCall.handler(async ({ input, context }) => {
      const userId = callerId({ context });
      const row = await calls.getRecord({ callId: input.callId });
      if (!row || !canReadCall({ callUserId: row.userId, requesterId: userId }))
        return null;
      return toCallRecord({ row });
    }),
  });
}
