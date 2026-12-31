import "@checkstack/test-utils-frontend/setup";
import {
  mockApi,
  renderPlugin,
  userPersona,
} from "@checkstack/test-utils-frontend";
import { afterEach, describe, expect, it } from "bun:test";
import { cleanup, fireEvent, waitFor } from "@testing-library/react";
import { VoiceApi, voiceAccess } from "@checkstack/voice-common";
import { CallSoundSection } from "./CallSoundSection";

const renderSection = ({
  asked = [],
  saved = [],
}: { asked?: string[]; saved?: unknown[] } = {}) =>
  renderPlugin({
    ui: <CallSoundSection />,
    as: userPersona({ rules: [voiceAccess.provider.qualifiedId] }),
    apis: [
      mockApi(VoiceApi, {
        getCallSoundSettings: async () => ({
          thinkingSound: true,
          fillerPhrases: true, bargeIn: true,
        }),
        setCallSoundSettings: async (value) => {
          saved.push(value);
          return { thinkingSound: true, fillerPhrases: false, bargeIn: true };
        },
        previewFillerPhrases: async ({ language }) => {
          asked.push(language);
          return {
            phrases: ["One moment, let me check."],
            audioBase64: "",
            mimeType: "audio/wav" as const,
          };
        },
      }),
    ],
  });

describe("CallSoundSection", () => {
  afterEach(cleanup);

  it("has one switch for the sound and one for the short phrase", async () => {
    const view = await renderSection();
    expect(
      await view.findByRole("switch", { name: /Sound while thinking/ }),
    ).toBeTruthy();
    expect(
      view.getByRole("switch", { name: /Say a short phrase first/ }),
    ).toBeTruthy();
  });

  it("saves the short phrase switch on its own", async () => {
    const saved: unknown[] = [];
    const view = await renderSection({ saved });
    fireEvent.click(
      await view.findByRole("switch", { name: /Say a short phrase first/ }),
    );
    await waitFor(() => expect(saved).toHaveLength(1));
    expect(saved[0]).toMatchObject({ fillerPhrases: false, bargeIn: true });
  });

  it("plays the phrases of the chosen call language", async () => {
    const asked: string[] = [];
    const view = await renderSection({ asked });
    fireEvent.click(
      await view.findByRole("button", { name: "Hear the phrases" }),
    );
    await waitFor(() => expect(asked).toEqual(["en"]));
    expect(view.getByText("Language of the phrases")).toBeTruthy();
  });
});
