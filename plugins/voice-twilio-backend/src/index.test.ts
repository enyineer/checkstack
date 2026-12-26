import { describe, expect, it } from "bun:test";
import {
  createTestPlugin,
  provideService,
} from "@checkstack/test-utils-backend";
import {
  speechLibraryExtensionPoint,
  voiceProviderExtensionPoint,
  voiceProviderHostRef,
} from "@checkstack/voice-backend-api";
import { createBuiltInFlowNodeTypeRegistry } from "@checkstack/voice-backend/flow-nodes";
import twilioBackend, { pruneCallsJob } from "./index";
import { createFakeHost } from "./test-support/fake-host";
import { WEBHOOK_PATH } from "./plugin-metadata";

function setup() {
  return createTestPlugin({
    plugin: twilioBackend,
    services: [
      provideService(
        voiceProviderHostRef,
        createFakeHost({
          config: {},
          nodes: createBuiltInFlowNodeTypeRegistry(),
        }).host,
      ),
    ],
  });
}

describe("voice-twilio backend", () => {
  it("registers the Twilio provider with the voice platform and owns a schema", async () => {
    const t = setup();
    await t.init();
    const [contribution] = t.contributionsTo(voiceProviderExtensionPoint);
    expect(contribution?.method).toBe("register");
    expect((contribution?.args[0] as { id: string }).id).toBe("twilio");
    expect(t.initDeclaration?.hasSchema).toBe(true);
  });

  it("contributes the provider-native Twilio speech entry, bound to its own qualified provider id", async () => {
    const t = setup();
    await t.init();
    const [contribution] = t.contributionsTo(speechLibraryExtensionPoint);
    const { entry } = contribution?.args[0] as {
      entry: { meta: { id: string; onlyWithProvider?: string } };
    };
    expect(entry.meta.id).toBe("twilio-native");
    expect(entry.meta.onlyWithProvider).toBe("voice-twilio.twilio");
  });

  it("prunes old call rows once an hour", async () => {
    const t = setup();
    await t.init();
    expect(t.jobs.map((job) => job.id)).toEqual([pruneCallsJob.id]);
    expect(pruneCallsJob).toEqual({ id: "prune-calls", label: "Delete old Twilio calls", intervalSeconds: 3600 });
  });

  it("serves its webhooks under the plugin's own namespace", () => {
    expect(WEBHOOK_PATH).toBe("/api/voice-twilio/hooks");
  });
});
