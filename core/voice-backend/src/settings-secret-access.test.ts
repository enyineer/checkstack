/**
 * Behavioral authorization of secrets in voice settings: the drift guard of the
 * handler-enforced check in `setProviderConfig`, `configureSpeechServer` and
 * `testSpeechServer`. The decision itself is pinned per kind of caller by
 * storage-backend, which shares it.
 */
import { describe, expect, it } from "bun:test";
import { call } from "@orpc/server";
import { configString, secret, Versioned } from "@checkstack/common";
import {
  internalSecretName,
  SECRET_USE_ACCESS_RULE_ID,
  secretsAccess,
} from "@checkstack/secrets-common";
import {
  createMemoryConfig,
  createMockRpcContext,
} from "@checkstack/test-utils-backend";
import type { SpeechLibraryEntry } from "@checkstack/voice-backend-api";
import { voiceAccess } from "@checkstack/voice-common";
import { z } from "zod";
import { createSpeechLibraryService } from "./library/library-service";
import type { InstallRow, LibraryStore } from "./library/store";
import { createProviderConfigService } from "./provider-config";
import { createProviderRegistry } from "./provider-registry";
import { createVoiceRouter, type VoiceRouterDeps } from "./router";

const PROVIDER = "test-plugin.trunk";
const SERVER = "remote-stt";
const MANAGE = voiceAccess.provider.qualifiedId;

const manager = { type: "user", id: "manager", accessRules: [MANAGE] } as const;
const secretUser = {
  type: "user",
  id: "secret-user",
  accessRules: [
    MANAGE,
    SECRET_USE_ACCESS_RULE_ID,
    secretsAccess.secret.read.qualifiedId,
  ],
} as const;
const admin = { type: "user", id: "admin", accessRules: ["*"] } as const;
const service = { type: "service", pluginId: "gitops" } as const;

const serverEntry = {
  meta: {
    id: SERVER,
    label: "Speech server",
    kind: "stt",
    setup: "self-hosted",
    requirements: { cpuCores: 0, ramMb: 0, diskMb: 0, gpu: "none", arches: [] },
  },
  artifacts: [],
  connection: { defaults: {}, placeholders: {} },
} as unknown as SpeechLibraryEntry;

async function setup() {
  const providers = createProviderRegistry();
  providers.register({
    provider: {
      id: "trunk",
      label: "Test trunk",
      config: new Versioned({
        version: 1,
        schema: z.object({
          host: configString({ "x-destination": true }),
          password: secret().optional(),
        }),
      }),
      placeCall: async () => {},
    },
    owner: { pluginId: "test-plugin" },
  });
  const providerConfig = createProviderConfigService({
    config: createMemoryConfig(),
    registry: providers,
  });
  await providerConfig.save({
    providerId: PROVIDER,
    input: { host: "sip.example", password: "typed" },
  });

  const installs = new Map<string, InstallRow>();
  const tested: Array<{ baseUrl: string; apiKey?: string }> = [];
  const library = createSpeechLibraryService({
    entries: () => [serverEntry],
    store: {
      getInstall: async ({ entryId }) => installs.get(entryId),
      upsertInstall: async (row) =>
        void installs.set(row.entryId, { ...row, installedAt: new Date() }),
    } as Partial<LibraryStore> as LibraryStore,
    voiceDir: "/nonexistent",
    podId: "pod",
    podLabel: "pod",
    cpuCount: () => 1,
    platform: "linux-x64",
    reconcilerDeps: {} as never,
    storage: {} as never,
    config: createMemoryConfig(),
    secretValue: async ({ name }) => `value-of-${name}`,
    testerOf: () => async ({ connection }) => {
      tested.push({ baseUrl: connection.baseUrl, apiKey: connection.apiKey });
      return { ok: true, message: "reachable" };
    },
    emitChanged: async () => {},
  });
  await library.configureRemote({
    entryId: SERVER,
    userId: "admin",
    settings: { baseUrl: "https://stt.example", apiKeySecretName: "STT_KEY" },
  });

  const router = createVoiceRouter({
    providers,
    providerConfig,
    library,
    recheckProvider: async () => {},
  } as Partial<VoiceRouterDeps> as VoiceRouterDeps);
  const as = (user: typeof manager | typeof secretUser | typeof admin | typeof service) => {
    const context = createMockRpcContext({
      user: user as Parameters<typeof createMockRpcContext>[0] extends
        | { user?: infer U }
        | undefined
        ? U
        : never,
    });
    return {
      saveProvider: (config: Record<string, unknown>) =>
        call(
          router.setProviderConfig,
          { providerId: PROVIDER, config },
          { context },
        ),
      saveServer: (settings: { baseUrl?: string; apiKeySecretId?: string }) =>
        call(
          router.configureSpeechServer,
          { entryId: SERVER, ...settings },
          { context },
        ),
      testServer: (settings: { baseUrl?: string; apiKeySecretId?: string }) =>
        call(
          router.testSpeechServer,
          { entryId: SERVER, ...settings },
          { context },
        ),
    };
  };
  return { as, tested, providerConfig, library };
}

const REENTER = (field: string) => ({
  code: "BAD_REQUEST",
  data: {
    code: "CONFIG_VALIDATION",
    issues: [{ path: [field], message: expect.any(String) }],
  },
});

it("the documented rule is the one the procedures carry", () => {
  expect(MANAGE).toBe("voice.provider.manage");
});

describe("a phone provider's saved password", () => {
  const moved = { host: "other.example", password: "" };

  it("is not sent to a new address for a caller who may not use secrets", async () => {
    const { as, providerConfig } = await setup();
    await expect(as(manager).saveProvider(moved)).rejects.toMatchObject(
      REENTER("password"),
    );
    expect(await providerConfig.load({ providerId: PROVIDER })).toEqual({
      host: "sip.example",
      password: "typed",
    });
    // Entering it again is how that caller moves the provider.
    await as(manager).saveProvider({ ...moved, password: "again" });
    expect(await providerConfig.load({ providerId: PROVIDER })).toEqual({
      host: "other.example",
      password: "again",
    });
  });

  it("follows for a secret user and an admin", async () => {
    for (const user of [secretUser, admin]) {
      const { as, providerConfig } = await setup();
      await as(user).saveProvider(moved);
      expect(await providerConfig.load({ providerId: PROVIDER })).toEqual({
        host: "other.example",
        password: "typed",
      });
    }
  });

  it("cannot be replaced by a reference to a secret the caller may not use", async () => {
    const { as } = await setup();
    const named = { host: "sip.example", password: "${{ secrets.OTHER }}" };
    await expect(as(manager).saveProvider(named)).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await as(secretUser).saveProvider(named);
  });
});

describe("a speech server's API key", () => {
  it("stays at its address, and is only chosen by somebody who may use secrets", async () => {
    const { as, tested, library } = await setup();
    const { saveServer, testServer } = as(manager);
    for (const attempt of [saveServer, testServer]) {
      await expect(
        attempt({ baseUrl: "https://other.example" }),
      ).rejects.toMatchObject(REENTER("apiKeySecretId"));
      await expect(
        attempt({ apiKeySecretId: "OTHER_KEY" }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
    }
    expect(tested).toEqual([]);
    expect(await library.connectionOf({ entryId: SERVER })).toMatchObject({
      baseUrl: "https://stt.example",
      apiKey: "value-of-STT_KEY",
    });
    // The saved connection as it is may be tested.
    expect(await testServer({})).toMatchObject({ ok: true });
  });

  it("may be moved and chosen by a secret user and an admin", async () => {
    for (const user of [secretUser, admin]) {
      const { as, tested } = await setup();
      const { testServer, saveServer } = as(user);
      const next = {
        baseUrl: "https://other.example",
        apiKeySecretId: "OTHER_KEY",
      };
      expect(await testServer(next)).toMatchObject({ ok: true });
      await saveServer(next);
      expect(tested).toEqual([
        { baseUrl: "https://other.example", apiKey: "value-of-OTHER_KEY" },
      ]);
    }
  });

  it("is never one of the platform's own secrets, whoever asks", async () => {
    const { as, tested } = await setup();
    for (const user of [manager, admin]) {
      const { saveServer, testServer } = as(user);
      for (const attempt of [saveServer, testServer]) {
        await expect(
          attempt({ apiKeySecretId: internalSecretName("some-plugin", "key") }),
        ).rejects.toMatchObject({
          code: "BAD_REQUEST",
          message: "Choose the API key from your saved secrets.",
        });
      }
    }
    expect(tested).toEqual([]);
  });
});
