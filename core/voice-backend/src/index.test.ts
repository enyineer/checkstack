import {
  directAcknowledgeServiceRef,
  notificationStrategyExtensionPoint,
} from "@checkstack/notification-backend-api";
import { describe, expect, it } from "bun:test";
import {
  callRouterError,
  createTestPlugin,
  provideService,
  stubExtensionPoint,
  userPrincipal,
} from "@checkstack/test-utils-backend";
import { coreServices } from "@checkstack/backend-api";
import { unregisterAllRegistriesByOwner } from "@checkstack/backend-api/host";
import { voiceAccess, voiceContract } from "@checkstack/voice-common";
import {
  outboundNetworkRef,
  pinnedArtifactExtensionPoint,
} from "@checkstack/outbound-proxy-backend-api";
import { storageServiceRef } from "@checkstack/storage-backend-api";
import {
  callConversationEngineExtensionPoint,
  ttsEngineExtensionPoint,
} from "@checkstack/voice-backend-api";
import voiceBackend from "./index";
import type { createVoiceRouter } from "./router";

function setup() {
  const registered: unknown[] = [];
  return {
    registered,
    plugin: createTestPlugin({
      plugin: voiceBackend,
      services: [
        provideService(coreServices.cacheManager, {
          getProvider: () => ({
            get: async () => undefined,
            set: async () => {},
            delete: async () => {},
            deleteByPrefix: async () => 0,
            has: async () => false,
          }),
        } as never),
        provideService(outboundNetworkRef, {
          fetchVerified: async () => {
            throw new Error("offline");
          },
          planDownload: async () => ({ candidates: [] }) as never,
          externalFetch: () => fetch,
        }),
        provideService(storageServiceRef, {
          registerNamespace: () => {},
          getNamespaceState: async () => ({
            state: "unconfigured",
            sizeClass: "large",
            message: "none",
          }),
        } as never),
        provideService(directAcknowledgeServiceRef, {
          acknowledge: async () => ({ status: "done", message: "ok" }),
          isStillNeeded: async () => true,
        }),
      ],
      extensionPoints: [
        stubExtensionPoint(pinnedArtifactExtensionPoint, {
          register: () => {},
          unregister: () => {},
        } as never),
        stubExtensionPoint(notificationStrategyExtensionPoint, {
          register: (strategy: unknown) => {
            registered.push(strategy);
          },
        } as never),
      ],
    }),
  };
}

describe("voice backend", () => {
  it("registers its router, the call-flow resource, capabilities and the place-call worker", async () => {
    const { plugin: t } = setup();
    await t.init();
    expect(t.routers.map((router) => router.contract)).toEqual([voiceContract]);
    expect(t.resources.map((r) => r.resource.type as string)).toEqual([
      "voice.call-flow",
    ]);
    expect(t.capabilities.map((c) => c.id)).toEqual(
      expect.arrayContaining([
        "voice.view",
        "voice.testCall",
        "voice.manage",
        "voice.provider",
      ]),
    );
    expect(t.workers.map((w) => w.names.queue).toSorted()).toEqual([
      "voice-place-call",
      "voice-prerender-clips",
      "voice-recheck-phone-provider",
    ]);
  });

  it("registers the voice notification strategy with the notification platform", async () => {
    const { plugin: t, registered } = setup();
    await t.init();
    expect(registered).toHaveLength(1);
    expect((registered[0] as { id: string }).id).toBe("voice");
  });

  it("offers the extension points providers, engines and the assistant contribute to", async () => {
    const { plugin: t } = setup();
    expect(t.ownedExtensionPoints.toSorted()).toEqual([
      "voice.callConversation",
      "voice.flowNodeType",
      "voice.provider",
      "voice.speechLibrary",
      "voice.speechToText",
      "voice.ttsEngine",
    ]);
  });

  it("refuses a duplicate engine, provider and call assistant, and drops them on uninstall", () => {
    const { plugin: t } = setup();
    const contributor = (pluginId: string) => ({ pluginId }) as never;
    const engine = {
      id: "dup-engine",
      label: "Dup",
      checkAvailable: async () => ({ available: true as const }),
      synthesize: async () => ({
        audio: new Uint8Array(),
        format: "pcm_s16le_8k" as const,
        durationMs: 0,
      }),
    };
    const tts = t.extensionPointHandle({
      ref: ttsEngineExtensionPoint,
      contributor: contributor("engine-a"),
    });
    tts.register(engine);
    // Engine ids are qualified by the plugin: the same local id from ANOTHER plugin is a different engine...
    expect(() =>
      t
        .extensionPointHandle({
          ref: ttsEngineExtensionPoint,
          contributor: contributor("engine-b"),
        })
        .register(engine),
    ).not.toThrow();
    // ...but one plugin cannot register the same id twice.
    expect(() => tts.register(engine)).toThrow();

    const assistant = {
      id: "assistant",
      label: "Assistant",
      isAvailable: async () => true,
      listConnections: async () => [],
      compose: async () => ({ text: "" }),
      respond: async () => ({ kind: "none" as const }),
    };
    const conversation = (pluginId: string) =>
      t.extensionPointHandle({
        ref: callConversationEngineExtensionPoint,
        contributor: contributor(pluginId),
      });
    conversation("ai-a").register(assistant);
    expect(() => conversation("ai-b").register(assistant)).toThrow(
      /'ai-a'.*'ai-b'/,
    );
    unregisterAllRegistriesByOwner({ pluginId: "ai-a" });
    expect(() => conversation("ai-b").register(assistant)).not.toThrow();
    unregisterAllRegistriesByOwner({ pluginId: "ai-b" });
    unregisterAllRegistriesByOwner({ pluginId: "engine-a" });
    unregisterAllRegistriesByOwner({ pluginId: "engine-b" });
  });

  it("refuses a signed-in user who holds no rule", async () => {
    const { plugin: t } = setup();
    await t.init();
    const router = t.routerAt<ReturnType<typeof createVoiceRouter>>();
    const error = await callRouterError({
      procedure: router.listProviders,
      input: {},
      as: userPrincipal({ id: "nobody", rules: [] }),
    });
    expect(error).toMatchObject({ code: "FORBIDDEN" });
  });

  it("keeps provider credentials behind the global provider rule", async () => {
    const { plugin: t } = setup();
    await t.init();
    const router = t.routerAt<ReturnType<typeof createVoiceRouter>>();
    const withManage = userPrincipal({
      id: "mgr",
      rules: [voiceAccess.callFlow.manage.qualifiedId],
    });
    for (const call of [
      () =>
        callRouterError({
          procedure: router.getProviderConfig,
          input: { providerId: "fake" },
          as: withManage,
        }),
      () =>
        callRouterError({
          procedure: router.setProviderConfig,
          input: { providerId: "fake", config: {} },
          as: withManage,
        }),
      () =>
        callRouterError({
          procedure: router.setActiveProvider,
          input: { providerId: "fake" },
          as: withManage,
        }),
      // Installing a speech engine or model is an instance-wide act on the host's disk.
      () =>
        callRouterError({
          procedure: router.getSpeechLibrary,
          input: undefined,
          as: withManage,
        }),
      () =>
        callRouterError({
          procedure: router.installSpeechEntry,
          input: { entryId: "flite" },
          as: withManage,
        }),
      // Voice choice, preview (CPU on the server) and pronunciations are speech settings too.
      () =>
        callRouterError({
          procedure: router.setSpeechVoice,
          input: { entryId: "kokoro", voiceId: "af_heart" },
          as: withManage,
        }),
      () =>
        callRouterError({
          procedure: router.previewSpeech,
          input: {},
          as: withManage,
        }),
      () =>
        callRouterError({
          procedure: router.listPronunciations,
          input: undefined,
          as: withManage,
        }),
      () =>
        callRouterError({
          procedure: router.addPronunciation,
          input: { word: "Grafana", kind: "respelling", value: "gra fah na" },
          as: withManage,
        }),
      () =>
        callRouterError({
          procedure: router.updatePronunciation,
          input: {
            id: "x",
            word: "Grafana",
            kind: "respelling",
            value: "gra fah na",
          },
          as: withManage,
        }),
      () =>
        callRouterError({
          procedure: router.deletePronunciation,
          input: { id: "x" },
          as: withManage,
        }),
    ]) {
      expect(await call()).toMatchObject({ code: "FORBIDDEN" });
    }
  });
});
