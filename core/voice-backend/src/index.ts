import {
  deliveryReportServiceRef,
  directAcknowledgeServiceRef,
  notificationFollowExtensionPoint,
  notificationResourceAccessExtensionPoint,
  notificationStrategyExtensionPoint,
  type DirectAcknowledgeService,
} from "@checkstack/notification-backend-api";
import { hostServices } from "@checkstack/backend-api/host";
import {
  emitResourceLifecycle,
  runUpgradeStep,
  createBackendPlugin,
  coreServices,
  type EmitHookFn,
  createOwnedRegistry,
  namesToResources,
} from "@checkstack/backend-api";
import { createCachedScope } from "@checkstack/cache-utils";
import {
  outboundNetworkRef,
  pinnedArtifactExtensionPoint,
} from "@checkstack/outbound-proxy-backend-api";
import { storageServiceRef } from "@checkstack/storage-backend-api";
import { resolveText, type InferClient } from "@checkstack/common";
import { AuthApi } from "@checkstack/auth-common";
import { NotificationApi } from "@checkstack/notification-common";
import {
  deferProblemKind,
  problemKindExtensionPoint,
} from "@checkstack/problems-backend-api";
import {
  SpeechLibraryEntrySchema,
  currentSpeechPlatform,
  effectiveCpuCount,
  speechLibraryExtensionPoint,
  callConversationEngineExtensionPoint,
  flowNodeTypeExtensionPoint,
  speechToTextEngineExtensionPoint,
  ttsEngineExtensionPoint,
  CALL_NOT_NEEDED,
  voiceHooks,
  voiceProviderExtensionPoint,
  voiceProviderHostRef,
  type CallConversationEngine,
  type SpeechLibraryEntry,
  type SpeechLibraryRegisterArgs,
  type SpeechToTextEngine,
  type TtsEngine,
  type VoiceProviderHost,
} from "@checkstack/voice-backend-api";
import {
  needsLicenseAcknowledgement,
  pluginMetadata,
  SPEECH_UPLOAD_ROUTE,
  voiceCallFlowResource,
  voiceCapabilities,
  voiceContract,
  voiceResourceTypes,
  evaluateSpeechReadiness,
  phoneProviderAlertType,
  phoneProviderProblem,
  phoneProviderTarget,
  callRetentionSettings,
  callSoundSettings,
} from "@checkstack/voice-common";
import { authGrantHooks } from "@checkstack/auth-common";
import { createAssistantSettingsService } from "./assistant-settings";
import { createVoiceConnectionUsage } from "./connection-usage";
import { connectionUsageExtensionPoint } from "@checkstack/integration-backend-api";
import { createCallService } from "./call-service";
import { createCalleeTimeZone } from "./call-context";
import { resolveVoiceDir } from "./data-dir";
import { createEngineRegistry } from "./engine-registry";
import { fixtureEntries } from "./library/fixture-entries";
import { createFixtureTtsEngine } from "./library/fixture-engine";
import {
  decideCallClaim,
  deferredJobId,
  GATE_RETRY_SECONDS,
} from "./library/job-gate";
import { createSpeechLibraryService } from "./library/library-service";
import { speechOfflineFiles } from "./library/offline-files";
import { newPodId } from "./library/pod-id";
import { speechNamespaceDefinition } from "./library/reconciler";
import { createSpeechUploadHandler } from "./library/upload-route";
import {
  createLibraryStoragePort,
  createReconcilerStorage,
} from "./library/storage-ports";
import { createDatabaseLeases, createLibraryStore } from "./library/store";
import { callRecords, callFlows } from "./schema";
import { eq } from "drizzle-orm";
import { createFakeVoiceProvider, offersFakeProvider } from "./fake-provider";
import { FlowService } from "./flow-service";
import {
  checkProviderJob,
  PlaceCallPayloadSchema,
  placeCallWorker,
  recheckProviderWorker,
  RecheckProviderPayloadSchema,
  PrerenderPayloadSchema,
  prerenderWorker,
  tidyClipsJob,
} from "./jobs";
import { createClipStore, TTS_CLIPS_NAMESPACE } from "./tts/clip-store";
import { createPrerenderer } from "./tts/prerender";
import {
  createPronunciationService,
  type PronunciationService,
} from "./tts/pronunciation-service";
import {
  createProviderConfigService,
  type ProviderConfigService,
} from "./provider-config";
import { createProviderHost } from "./provider-host";
import { createProviderHealthStore } from "./provider-health-store";
import { createProviderMonitor } from "./provider-monitor";
import { buildPhoneProviderDispatch } from "./problems";
import { createPhoneProviderNotificationAccessResolver } from "./notification-access";
import { createProviderRegistry } from "./provider-registry";
import { callsWithoutJob, wasAnswered } from "./call-queue";
import { createCallReporter } from "./call-report";
import { createVoiceRouter } from "./router";
import {
  createFlowNodeTypeRegistry,
  flowNodeTypeExtensionFor,
  registerBuiltInFlowNodeTypes,
} from "./flow-nodes";
import * as schema from "./schema";
import { createVoiceStrategy } from "./strategy";
import { sweepStuckCalls, sweepStuckCallsJob } from "./sweep";
import { pruneCallRecords, pruneCallRecordsJob } from "./retention";
import { createSpeechService } from "./speech-service";
import { createTtsService } from "./tts-service";

/** The name calls say for `{{instance.name}}`. */
/** What a provider gets when it reaches the host before `init` has wired it. */
const hostNotReady = () =>
  new Error("voice: provider host not initialized yet");

const instanceName = () => process.env.INSTANCE_NAME || "Checkstack";

/** The largest body the upload route accepts; the exact pinned size is checked per file. */
const SPEECH_UPLOAD_MAX_BYTES = 4 * 1024 ** 3;

export default createBackendPlugin({
  metadata: pluginMetadata,

  register(env) {
    env.registerCapabilities(Object.values(voiceCapabilities));
    const flowRegistration = env.registerResource({
      resource: voiceCallFlowResource,
    });

    // Providers (SIP, Twilio, ...) register through the extension point; the
    // registration is buffered, so load order does not matter. Every provider is
    // stored under `<pluginId>.<id>`.
    const providers = createProviderRegistry();
    env.registerExtensionPoint({
      ref: voiceProviderExtensionPoint,
      create: ({ plugin }) => ({
        register: (provider) =>
          providers.register({
            provider,
            owner: { pluginId: plugin.pluginId },
          }),
      }),
    });
    // Flow node types (what a node in a call flow is and does). The six
    // built-in ones register through the very same function a plugin's
    // contribution goes through; the registration is buffered like every other.
    const flowNodes = createFlowNodeTypeRegistry();
    registerBuiltInFlowNodeTypes({ registry: flowNodes });
    env.registerExtensionPoint({
      ref: flowNodeTypeExtensionPoint,
      create: ({ plugin }) =>
        flowNodeTypeExtensionFor({
          registry: flowNodes,
          pluginId: plugin.pluginId,
        }),
    });
    // The fake provider scripts key presses for tests and local development.
    if (offersFakeProvider()) {
      providers.register({
        provider: createFakeVoiceProvider(),
        owner: { pluginId: pluginMetadata.pluginId },
      });
    }

    // The speech provider library. The platform defines the contract; engine
    // PLUGINS supply entries (the platform ships none). LICENSE RULE: an entry
    // that is not permissively licensed must be install-on-request (never baked
    // into the image) and carry a notice the administrator acknowledges.
    // Entry ids name the installed rows, the shared files and the folder every
    // pod extracts into (`engines/<entryId>`), and a data migration cannot
    // rename a folder on every pod's disk. So the built-in entries keep their
    // short ids; an entry of any other plugin is `<pluginId>.<id>`.
    const libraryEntries = createOwnedRegistry<SpeechLibraryEntry>({
      name: "voice.speechLibrary",
      idMode: "legacy",
      idOf: (entry) => entry.meta.id,
    });
    const voiceOwner = { pluginId: pluginMetadata.pluginId, firstParty: true };
    for (const entry of fixtureEntries()) {
      libraryEntries.register({ owner: voiceOwner, definition: entry });
    }
    // Per entry, what the contributing plugin registered beside it.
    const entryHooks = new Map<
      string,
      Pick<SpeechLibraryRegisterArgs, "engineProblem" | "testConnection">
    >();
    env.registerExtensionPoint({
      ref: speechLibraryExtensionPoint,
      create: ({ plugin }) => ({
        register: ({ entry, engineProblem, testConnection }) => {
          const parsed = SpeechLibraryEntrySchema.parse(entry);
          if (
            needsLicenseAcknowledgement({ licenses: parsed.meta.licenses }) &&
            (!parsed.meta.installOnRequest || !parsed.meta.licenseNotice)
          ) {
            throw new Error(
              `Speech library entry "${parsed.meta.id}" has a non-permissive license: it must be installOnRequest with a licenseNotice.`,
            );
          }
          libraryEntries.register({
            owner: plugin,
            definition: parsed,
          });
          entryHooks.set(parsed.meta.id, { engineProblem, testConnection });
          const entryId = parsed.meta.id;
          return {
            localFiles: async () => libraryRef.current?.localFiles({ entryId }),
            localProgram: async () =>
              libraryRef.current?.programOf({ entryId }),
            // Only the entries this entry's variants declare they need.
            localProgramOf: async ({ entryId: otherId }) =>
              (parsed.variants ?? []).some((variant) =>
                variant.requiresEntries?.includes(otherId),
              )
                ? libraryRef.current?.programOf({ entryId: otherId })
                : undefined,
            connection: async () =>
              libraryRef.current?.connectionOf({ entryId }),
          };
        },
      }),
    });

    // Text-to-speech and speech-to-text engines are contributed by plugins
    // (flite, espeak-ng, neural models, remote servers, ...); the platform
    // ships none. Filled in init: the library and the pronunciations are read lazily.
    const voiceDir = resolveVoiceDir();
    const libraryRef: {
      current?: ReturnType<typeof createSpeechLibraryService>;
    } = {};
    const pronunciationsRef: { current?: PronunciationService } = {};
    const pronunciationOverrides = async () =>
      (await pronunciationsRef.current?.overrides()) ?? [];
    // Engine ids are stored (and served) as `<pluginId>.<id>`.
    const ttsEngines = createEngineRegistry<TtsEngine>({
      name: "voice.ttsEngine",
    });
    // The end-to-end tests' fixture voices speak a tone (never in production: no fixture entries exist there).
    for (const fixture of fixtureEntries()) {
      ttsEngines.register({
        owner: voiceOwner,
        engine: createFixtureTtsEngine({
          id: fixture.meta.id,
          ready: async () => {
            const states = await libraryRef.current?.localEntryStates();
            return states?.[fixture.meta.id] === "ready";
          },
        }),
      });
    }
    env.registerExtensionPoint({
      ref: ttsEngineExtensionPoint,
      create: ({ plugin }) => ({
        register: (engine) => {
          ttsEngines.register({ owner: { pluginId: plugin.pluginId }, engine });
        },
      }),
    });

    // Speech to text, and the call assistant (contributed by the AI plugin;
    // absent = keys and fixed texts only).
    const speechEngines = createEngineRegistry<SpeechToTextEngine>({
      name: "voice.speechToText",
    });
    env.registerExtensionPoint({
      ref: speechToTextEngineExtensionPoint,
      create: ({ plugin }) => ({
        register: (engine) => {
          speechEngines.register({
            owner: { pluginId: plugin.pluginId },
            engine,
          });
        },
      }),
    });
    // The ONE call assistant. A second contribution throws, naming both plugins
    // (it used to replace the first silently), and the assistant leaves with its plugin.
    const conversationEngines = createOwnedRegistry<CallConversationEngine>({
      name: "voice.callConversation",
      idMode: "prefix",
      validate: ({ owner }) => {
        const existing = conversationEngines.entries()[0];
        if (existing) {
          throw new Error(
            `Duplicate voice.callConversation: plugin '${existing.ownerPluginId}' already registered the call assistant, ` +
              `so plugin '${owner.pluginId}' cannot register one too.`,
          );
        }
      },
    });
    const conversationEngine = (): CallConversationEngine | undefined =>
      conversationEngines.list()[0];
    env.registerExtensionPoint({
      ref: callConversationEngineExtensionPoint,
      create: ({ plugin }) => ({
        register: (engine) => {
          conversationEngines.register({
            owner: { pluginId: plugin.pluginId },
            definition: engine,
          });
        },
      }),
    });

    // Providers that report from webhooks (Twilio) cannot hold `onEvent` across
    // pods; they read and report through this host, wired to the real call
    // service in init().
    let providerHost: VoiceProviderHost | undefined;
    env.registerService({
      ref: voiceProviderHostRef,
      impl: {
        flowNodes,
        reportEvent: (args) => {
          if (!providerHost) throw hostNotReady();
          return providerHost.reportEvent(args);
        },
        getCall: (args) => {
          if (!providerHost) throw hostNotReady();
          return providerHost.getCall(args);
        },
        respond: (args) => {
          if (!providerHost) throw hostNotReady();
          return providerHost.respond(args);
        },
        thinkingSound: () => {
          if (!providerHost) throw hostNotReady();
          return providerHost.thinkingSound();
        },
        fillerPhrases: (args) => {
          if (!providerHost) throw hostNotReady();
          return providerHost.fillerPhrases(args);
        },
        bargeIn: (args) => {
          if (!providerHost) throw hostNotReady();
          return providerHost.bargeIn(args);
        },
        resolveConfig: (args) => {
          if (!providerHost) throw hostNotReady();
          return providerHost.resolveConfig(args);
        },
      },
    });

    // Wired in afterPluginsReady (the hook emitter exists only after init).
    let emitHookRef: EmitHookFn | undefined;
    let providerConfigRef: ProviderConfigService | undefined;
    let startLibrary: (() => () => void) | undefined;
    let reconcileLibrary: (() => Promise<void>) | undefined;
    let shutdownLibrary: (() => Promise<void>) | undefined;
    let queuePrerender: (() => Promise<void>) | undefined;
    let directAcknowledge: DirectAcknowledgeService | undefined;
    let reportFinishedCall: ReturnType<typeof createCallReporter> | undefined;
    let removeTeamFlows:
      | ((args: { teamIds: string[]; emitHook: EmitHookFn }) => Promise<void>)
      | undefined;

    // A pod that leaves on purpose removes its own speech library report, so the
    // settings page does not count it until the report expires. Idempotent.
    env.registerShutdownHook({
      name: "voice-remove-speech-pod-report",
      timeoutMs: 3000,
      run: async () => {
        await shutdownLibrary?.();
      },
    });

    env.registerSettings({ definition: callRetentionSettings });
    env.registerSettings({ definition: callSoundSettings });

    // ─── Problems: "Phone calls are not working" ────────────────────────────
    let problemNotifications: InferClient<typeof NotificationApi> | undefined;
    const providerProblems = deferProblemKind({
      kind: phoneProviderProblem,
      notify: async (context) => {
        if (!problemNotifications) {
          throw new Error(
            "Notification client not ready yet; the outbox retries",
          );
        }
        await problemNotifications.notifyFollowers(
          buildPhoneProviderDispatch({ context }),
        );
      },
    });

    env.registerInit({
      schema,
      clients: { notification: NotificationApi, authClient: AuthApi },
      deps: {
        settings: coreServices.settings,
        rpc: coreServices.rpc,
        logger: coreServices.logger,
        advisoryLock: coreServices.advisoryLock,
        config: coreServices.config,
        cacheManager: coreServices.cacheManager,
        rpcClientAsUser: hostServices.rpcClientAsUser,
        directAcknowledge: directAcknowledgeServiceRef,
        deliveryReports: deliveryReportServiceRef,
        network: outboundNetworkRef,
        storage: storageServiceRef,
        secrets: coreServices.secrets,
        auth: coreServices.auth,
      },
      init: async ({
        clients: { notification, authClient },
        database,
        settings,
        rpc,
        logger,
        config,
        cacheManager,
        rpcClientAsUser,
        directAcknowledge: acknowledgeService,
        deliveryReports,
        network,
        storage,
        secrets,
        auth: coreAuth,
      }) => {
        directAcknowledge = acknowledgeService;
        providerProblems.registerOn({
          extensionPoint: env.getExtensionPoint(problemKindExtensionPoint),
          logger,
        });
        problemNotifications = notification;
        const follows = env.getExtensionPoint(notificationFollowExtensionPoint);
        follows.registerTarget(phoneProviderTarget);
        follows.registerAlertType(phoneProviderAlertType);
        env
          .getExtensionPoint(notificationResourceAccessExtensionPoint)
          .register(
            createPhoneProviderNotificationAccessResolver({ authClient }),
          );

        const flows = new FlowService(database, flowNodes);
        const providerConfig = createProviderConfigService({
          config,
          registry: providers,
        });
        providerConfigRef = providerConfig;
        const libraryStore = createLibraryStore({ db: database });
        // Preferences name library ENTRIES; `libraryRef` is filled below.
        const preferredEngine =
          (kind: "tts" | "stt") =>
          async ({ locale }: { locale: string }) => {
            const entryId = await libraryRef.current?.preferredEntry({
              kind,
              locale,
            });
            return entryId;
          };
        const cache = createCachedScope({
          cacheManager,
          pluginId: pluginMetadata.pluginId,
        });
        // Clips of model voices: audio in the shared storage, indexed in Postgres, so a fixed
        // prompt is synthesized once for the whole cluster.
        const clips = createClipStore({ db: database, storage });
        const tts = createTtsService({
          preferred: preferredEngine("tts"),
          engines: () => ttsEngines.list(),
          // The shared platform cache: a prompt synthesized on one pod is reused by all.
          cache,
          clips,
          voiceFor: async ({ entryId }) =>
            libraryRef.current?.selectedVoice({ entryId }),
          speedFor: async (args) => libraryRef.current?.speedOf(args),
          pronunciations: pronunciationOverrides,
          log: (message) => logger.warn(`[voice] ${message}`),
        });
        const prerenderer = createPrerenderer({
          db: database,
          tts,
          clips,
          nodes: flowNodes,
        });
        // A voice, pronunciation or engine change re-renders every flow's prompts in the background.
        const queuePrerenderAll = async ({
          delaySeconds = 5,
        }: { delaySeconds?: number } = {}) => {
          await prerender.enqueue({
            data: { target: "all" },
            jobId: "prerender-all",
            startDelay: delaySeconds,
          });
        };
        const pronunciations = createPronunciationService({
          db: database,
          cache,
          builtIn: () =>
            ttsEngines.list().flatMap((engine) => engine.pronunciations ?? []),
          onChanged: () => queuePrerenderAll(),
        });
        pronunciationsRef.current = pronunciations;
        // The library changed (an engine installed, a voice chosen): once this pod has reconciled, render again.
        queuePrerender = () => queuePrerenderAll({ delaySeconds: 30 });
        const prerender = env.registerWorker({
          ...prerenderWorker,
          payload: PrerenderPayloadSchema,
          handler: async ({ data: job }) => {
            if (job.target === "all") {
              await prerender.enqueue({
                data: { target: "built-in" },
                jobId: "prerender-built-in",
              });
              for (const flowId of await prerenderer.allFlowIds()) {
                await prerender.enqueue({
                  data: { target: "flow", flowId },
                  jobId: `prerender-flow-${flowId}`,
                });
              }
              return;
            }
            const result =
              job.target === "built-in"
                ? await prerenderer.builtIn()
                : await prerenderer.flow({ flowId: job.flowId });
            logger.debug(
              `[voice] Prepared ${result.chunks} clip(s), ${result.synthesized} new (${job.target}).`,
            );
          },
        });
        env.registerJob({
          ...tidyClipsJob,
          run: async () => {
            const result = await prerenderer.tidy({ now: new Date() });
            if (result.released + result.dropped > 0) {
              logger.debug(
                `[voice] Released ${result.released} flow pin(s), dropped ${result.dropped} idle clip(s).`,
              );
            }
          },
        });

        const podId = newPodId();
        // The speech library: desired state in Postgres, a reconciler on every pod.
        storage.registerNamespace({
          id: TTS_CLIPS_NAMESPACE,
          sizeClass: "small",
          label: "Voice: prompt clips",
          description:
            "Prepared speech of call prompts (a few words each), shared with every server.",
          listReferenced: () => clips.referencedSha256(),
        });
        storage.registerNamespace(
          speechNamespaceDefinition({
            listReferenced: () => libraryStore.referencedSha256(),
          }),
        );
        const library = createSpeechLibraryService({
          entries: () => libraryEntries.list(),
          // No engine is vendored: the settings page offers one to install. The end-to-end
          // tests (fixture entries, never in production) offer their tiny fixture engine instead.
          // The recommended voice is declared by the entries' own metadata (`recommendedRank`).
          store: libraryStore,
          voiceDir,
          podId,
          cpuCount: () => effectiveCpuCount(),
          platform: currentSpeechPlatform(),
          reconcilerDeps: {
            network,
            leases: createDatabaseLeases({ db: database }),
            storage: createReconcilerStorage({ storage }),
            log: (message) => logger.info(`[voice] ${message}`),
          },
          // Why the engine program of an entry is missing here, as its plugin declares it.
          engineProblem: async ({ entryId }) => {
            const problem = await entryHooks.get(entryId)?.engineProblem?.();
            return problem === undefined ? undefined : resolveText(problem);
          },
          providerNameOf: ({ providerId }) => {
            const provider = providers.get(providerId);
            return provider ? resolveText(provider.label) : undefined;
          },
          testerOf: ({ entryId }) => entryHooks.get(entryId)?.testConnection,
          // Which language packs are suggested for one click.
          flowLanguages: async () => {
            const rows = await database
              .selectDistinct({ language: callFlows.language })
              .from(callFlows);
            return rows.map((row) => row.language);
          },
          speedRangeOf: ({ entryId }) =>
            ttsEngines
              .list()
              .find((engine) => engine.libraryEntryId === entryId)?.speedRange,
          storage: createLibraryStoragePort({ storage }),
          config,
          secretValue: ({ name }) => secrets.resolver.resolveSecret({ name }),
          emitChanged: async () => {
            await emitHookRef?.({
              hook: voiceHooks.speechLibraryChanged,
              payload: { originPodId: podId },
            });
          },
          log: (message) => logger.info(`[voice] ${message}`),
        });
        libraryRef.current = library;
        startLibrary = () => library.start();
        reconcileLibrary = () => library.reconcile();
        shutdownLibrary = () => library.shutdown();
        // The air-gapped install: upload a pinned file (streamed to the shared storage).
        // Engine plugins register their entries in their own init, possibly after this one, so the
        // body limit is a ceiling; `acceptUpload` refuses any size that is not exactly a pinned file's.
        rpc.registerHttpHandler({
          handler: createSpeechUploadHandler({
            auth: coreAuth,
            library,
            logger,
          }),
          path: SPEECH_UPLOAD_ROUTE,
          maxBodyBytes: SPEECH_UPLOAD_MAX_BYTES,
        });
        // The offline bundle lists every pinned artifact of every local entry.
        env.getExtensionPoint(pinnedArtifactExtensionPoint).register({
          id: "speech-library",
          label: "Speech library",
          list: () => speechOfflineFiles({ entries: libraryEntries.list() }),
        });

        const speech = createSpeechService({
          preferred: preferredEngine("stt"),
          engines: () => speechEngines.list(),
          warn: (message) => logger.warn(`[voice] ${message}`),
        });

        const assistantSettings = createAssistantSettingsService({
          config,
          engine: () => conversationEngine(),
        });
        env
          .getExtensionPoint(connectionUsageExtensionPoint)
          .register(
            createVoiceConnectionUsage({ settings: assistantSettings }),
          );

        const placeCall = env.registerWorker({
          ...placeCallWorker,
          payload: PlaceCallPayloadSchema,
          handler: async ({ data: { callId, attempt } }) => {
            // Only a pod whose speech engines are ready places a call: a pod
            // still installing one defers the job so a ready pod can take it.
            const gate = await callGate({ callId, attempt: attempt ?? 0 });
            if (gate.action === "defer") {
              logger.debug(`[voice] Deferring call ${callId}: ${gate.reason}`);
              await placeCall.enqueue({
                data: { callId, attempt: gate.nextAttempt },
                jobId: deferredJobId({ callId, attempt: gate.nextAttempt }),
                startDelay: GATE_RETRY_SECONDS,
              });
              return;
            }
            await calls.runCall({ callId });
          },
        });
        const callGate = async ({
          callId,
          attempt,
        }: {
          callId: string;
          attempt: number;
        }) => {
          const [record] = await database
            .select({
              providerId: callRecords.providerId,
              flow: callRecords.compiledFlow,
            })
            .from(callRecords)
            .where(eq(callRecords.callId, callId));
          if (!record) return { action: "run" as const };
          const usesPlatformSpeech =
            providers.get(record.providerId)?.capabilities
              ?.usesPlatformSpeech === true;
          if (!usesPlatformSpeech) return { action: "run" as const };
          const [ttsStatus, sttStatus, installed] = await Promise.all([
            tts.status(),
            speech.status(),
            libraryStore.listInstalls(),
          ]);
          const flowListens = JSON.stringify(record.flow).includes(
            '"type":"listen"',
          );
          // Speech recognition is wanted once an entry that listens is installed (an engine) or configured (a connection).
          const sttEntryIds = new Set(
            libraryEntries
              .list()
              .filter((entry) => entry.meta.kind !== "tts")
              .map((entry) => entry.meta.id),
          );
          const localStt = installed.some(
            (row) => sttEntryIds.has(row.entryId) && row.settings === null,
          );
          const remoteStt = installed.some(
            (row) => sttEntryIds.has(row.entryId) && row.settings !== null,
          );
          return decideCallClaim({
            usesPlatformSpeech,
            ttsReady: ttsStatus.available,
            flowListens,
            sttWanted: localStt || remoteStt,
            sttReady: sttStatus.available,
            attempt,
          });
        };
        const providerMonitor = createProviderMonitor({
          store: createProviderHealthStore({ db: database }),
          problems: providerProblems,
          providers,
          providerConfig,
          // Cluster wide: a voice is usable when it is ready on some server or connected.
          voiceProblem: async () => {
            const { entries } = await library.list();
            const readiness = evaluateSpeechReadiness({ entries });
            return readiness.canActivate ? undefined : readiness.message;
          },
          hasLiveCall: ({ providerId }) =>
            calls.hasLiveCall({ providerId, now: new Date() }),
          logger,
        });
        env.registerJob({
          ...checkProviderJob,
          run: async () => {
            await providerMonitor.check({ trigger: "scheduled" });
          },
        });
        const recheck = env.registerWorker({
          ...recheckProviderWorker,
          payload: RecheckProviderPayloadSchema,
          handler: async () => {
            await providerMonitor.check({ trigger: "settings" });
          },
        });
        const thinkingSoundEnabled = async () => {
          const sounds = await settings.get(callSoundSettings);
          return sounds.thinkingSound;
        };
        const bargeInEnabled = async () => {
          const sounds = await settings.get(callSoundSettings);
          return sounds.bargeIn;
        };
        const fillerPhrasesEnabled = async () => {
          const sounds = await settings.get(callSoundSettings);
          return sounds.fillerPhrases;
        };
        // The zone local times are told in on a call.
        const calleeTimeZone = createCalleeTimeZone({
          savedTimeZone: async ({ userId }) => {
            const { timeZone } = await notification.getSavedTimeZone({
              userId,
            });
            return timeZone;
          },
          logger,
        });
        const calls = createCallService({
          calleeTimeZone,
          monitor: providerMonitor,
          db: database,
          logger,
          flows,
          flowNodes,
          providers,
          providerConfig,
          tts,
          stt: speech,
          directAcknowledge: () => directAcknowledge,
          conversationEngine: () => conversationEngine(),
          assistantConnectionId: () => assistantSettings.connectionId(),
          thinkingSoundEnabled,
          bargeInEnabled,
          fillerPhrasesEnabled,
          enqueue: async ({ callId, jobId = callId, delaySeconds }) => {
            await placeCall.enqueue({
              data: { callId },
              jobId,
              ...(delaySeconds === undefined
                ? {}
                : { startDelay: delaySeconds }),
            });
          },
          onFinished: async ({ call, detail, willRetry, notNeeded, tx }) => {
            await emitHookRef?.({
              hook: voiceHooks.callFinished,
              payload: {
                callId: call.callId,
                notificationId: call.notificationId,
                providerId: call.providerId,
                outcome: call.outcome,
                status: notNeeded ? CALL_NOT_NEEDED : call.status,
                detail,
                willRetry,
                answered: wasAnswered({ call }),
              },
              tx,
            });
          },
        });
        reportFinishedCall = createCallReporter({
          getRecord: calls.getRecord,
          deliveryReports,
        });

        providerHost = createProviderHost({
          calls,
          providerConfig,
          flowNodes,
          thinkingSound: thinkingSoundEnabled,
          fillerPhrasesEnabled,
          bargeInEnabled,
        });

        // A call whose provider never reported an end is failed, not left open,
        // and a waiting call whose job was lost is queued again.
        env.registerJob({
          ...sweepStuckCallsJob,
          run: async () => {
            const failed = await sweepStuckCalls({
              db: database,
              now: new Date(),
              handleEvent: ({ event }) => calls.handleEvent({ event }),
              logger,
            });
            if (failed > 0)
              logger.warn(
                `[voice] Failed ${failed} call(s) that never reported an end.`,
              );
            const now = new Date();
            const minute = Math.floor(now.getTime() / 60_000);
            for (const callId of await callsWithoutJob({ db: database, now })) {
              await placeCall.enqueue({
                data: { callId },
                jobId: `${callId}~sweep-${minute}`,
              });
            }
          },
        });

        env.registerJob({
          ...pruneCallRecordsJob,
          run: async ({ logger: jobLogger }) => {
            const { retentionDays } = await settings.get(callRetentionSettings);
            const removed = await pruneCallRecords({
              db: database,
              before: new Date(Date.now() - retentionDays * 24 * 60 * 60_000),
            });
            if (removed > 0)
              jobLogger.info(`[voice] Deleted ${removed} old call record(s).`);
          },
        });

        env
          .getExtensionPoint(notificationStrategyExtensionPoint)
          .register(createVoiceStrategy({ callService: calls, instanceName }));

        removeTeamFlows = async ({ teamIds, emitHook }) => {
          const ids = await flows.removeOfTeams({
            teamIds,
            onRemoved: ({ tx, ids: removed }) =>
              emitResourceLifecycle({
                emitHook,
                event: "deleted",
                resourceType: voiceResourceTypes.callFlow,
                ids: removed,
                tx,
              }),
          });
          for (const flowId of ids) {
            await clips.unpin({ owner: flowId }).catch(() => {});
          }
        };

        rpc.registerRouter({
          router: createVoiceRouter({
            flows,
            flowNodes,
            calls,
            providers,
            providerConfig,
            monitor: providerMonitor,
            recheckProvider: async () => {
              await recheck.enqueue({
                data: {},
                jobId: `recheck-${Date.now()}`,
              });
            },
            ttsStatus: () => tts.status(),
            speech: {
              status: (args) => speech.status(args),
              conversationEngine: () => conversationEngine(),
            },
            library,
            tts,
            pronunciations,
            prerender: {
              flow: async ({ flowId }) => {
                await prerender.enqueue({
                  data: { target: "flow", flowId },
                  jobId: `prerender-flow-${flowId}`,
                  startDelay: 2,
                });
              },
              forget: ({ flowId }) => clips.unpin({ owner: flowId }),
            },
            assistantSettings,
            calleeTimeZone,
            rpcClientAsUser,
            instanceName,
          }),
          contract: voiceContract,
        });

        // Let the Teams admin resolve `voice.call-flow` grants by name + search.
        flowRegistration.provide({
          resolver: {
            resolve: async ({ ids }) =>
              namesToResources({ names: await flows.namesOf({ ids }) }),
            search: async ({ query, limit }) => ({
              items: await flows.search({ query, limit }),
            }),
          },
        });

        logger.debug(
          `Voice backend initialized (${providers.list().length} provider(s), ${speechEngines.size} speech engine(s)).`,
        );
      },
      afterPluginsReady: async ({ emitHook, onHook, logger, advisoryLock }) => {
        emitHookRef = emitHook;
        // The outcome of a call is what the delivery log shows for it.
        onHook({
          hook: voiceHooks.callFinished,
          listener: async (call) => {
            await reportFinishedCall?.(call);
          },
          options: {
            mode: "work-queue",
            workerGroup: "voice-delivery-report",
            staleAfterSeconds: "never",
          },
        });
        // A deleted team takes its call flows with it (a change without an
        // object type is a deleted team). One pod claims each change.
        onHook({
          hook: authGrantHooks.teamGrantsChanged,
          listener: async (change) => {
            if (change.objectType !== undefined) return;
            await removeTeamFlows?.({ teamIds: change.teamIds, emitHook });
          },
          options: {
            mode: "work-queue",
            workerGroup: "voice-team-cleanup",
            staleAfterSeconds: "never",
          },
        });
        // Provider settings saved before ids were qualified name a provider by
        // its bare id; rename them now that every provider plugin registered.
        await runUpgradeStep({
          name: "Renaming phone providers in saved settings",
          logger,
          run: async () => {
            const migrated = await providerConfigRef?.migrateLegacyIds();
            if (migrated && migrated.renamed.length > 0) {
              logger.info(
                `Qualified ${migrated.renamed.length} saved phone provider setting(s).`,
              );
            }
          },
        });
        await runUpgradeStep({
          name: "Encrypting the stored phone provider settings",
          logger,
          run: async () => providerConfigRef?.heal({ advisoryLock, logger }),
        });
        // Every app pod reconciles its own data volume when the library changes.
        onHook({
          hook: voiceHooks.speechLibraryChanged,
          listener: async () => {
            await reconcileLibrary?.();
            await queuePrerender?.().catch(() => {});
          },
          options: { mode: "broadcast" },
        });
        // This pod's reconcile loop, then the prompts prepared by an earlier release (or for a voice installed meanwhile) are checked once.
        void (async () => {
          startLibrary?.();
          await queuePrerender?.().catch(() => {});
        })();
      },
    });
  },
});
