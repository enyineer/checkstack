import "@checkstack/test-utils-frontend/setup";
import { mockApi, renderPlugin, userPersona } from "@checkstack/test-utils-frontend";
import { afterEach, describe, expect, it } from "bun:test";
import { cleanup, waitFor } from "@testing-library/react";
import { VoiceApi, defaultCallFlowGraph, voiceAccess, type VoiceStatus } from "@checkstack/voice-common";
import { TestCallPanel } from "./TestCallPanel";

const renderPanel = (
  change: Partial<VoiceStatus>,
  language?: "en" | "de",
) =>
  renderPlugin({
    ui: <TestCallPanel
        graph={defaultCallFlowGraph()}
        blocked={undefined}
        language={language ?? "en"}
      />,
    as: userPersona({ rules: [voiceAccess.callFlow.operate.qualifiedId] }),
    apis: [
      mockApi(VoiceApi, {
        getVoiceStatus: async (): Promise<VoiceStatus> => ({
          tts: { available: false, engineId: null, reason: "No voice is installed." },
          activeProviderId: "p",
          activeProviderUsesPlatformSpeech: false,
          hasPhoneNumber: true,
          languages: [],
          speech: { recognition: { available: false }, assistant: { available: false } },
          ...change,
        }),
      }),
    ],
  });

describe("TestCallPanel without an installed voice", () => {
  afterEach(cleanup);

  it("offers the test call when the provider speaks by itself", async () => {
    const view = await renderPanel({});
    await waitFor(() =>
      expect(view.getByRole("button", { name: "Test call" })).toHaveProperty("disabled", false),
    );
    expect(view.queryByText(/No voice is installed/)).toBeNull();
  });

  it("blocks it when the provider needs one of ours", async () => {
    const view = await renderPanel({ activeProviderUsesPlatformSpeech: true });
    expect(await view.findByText(/No voice is installed/)).toBeTruthy();
    expect(view.getByRole("button", { name: "Test call" })).toHaveProperty("disabled", true);
  });
});

describe("TestCallPanel for a flow in another language", () => {
  afterEach(cleanup);

  it("blocks a test call when no voice speaks the language", async () => {
    const view = await renderPanel(
      {
        activeProviderUsesPlatformSpeech: true,
        tts: { available: true, engineId: "p.v" },
        languages: [{ language: "de", voice: false, recognition: false }],
      },
      "de",
    );
    await waitFor(() =>
      expect(view.getByRole("button", { name: "Test call" })).toHaveProperty(
        "disabled",
        true,
      ),
    );
    expect(view.getByText(/German/)).toBeTruthy();
  });
});
