import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import {
  cleanup,
  mockApi,
  renderPlugin,
} from "@checkstack/test-utils-frontend";
import { act, fireEvent, waitFor } from "@testing-library/react";
import { VoiceApi } from "@checkstack/voice-common";
import voicePlugin from "../index";
import { ProviderSection } from "./ProviderSection";

afterEach(() => cleanup());

const provider = {
  id: "voice-test.test",
  displayName: "Test provider",
  active: true,
  configured: true,
  supportsTest: false,
  usesPlatformSpeech: false,
};

describe("phone provider settings", () => {
  it("has nothing unsaved after a typed secret was saved", async () => {
    const view = await renderPlugin({
      plugin: voicePlugin,
      ui: <ProviderSection />,
      apis: [
        mockApi(VoiceApi, {
          listProviders: async () => ({ providers: [provider] }),
          getProviderConfig: async () => ({
            providerId: provider.id,
            displayName: provider.displayName,
            schema: {
              type: "object",
              properties: {
                token: { type: "string", title: "Token", "x-secret": true },
              },
            },
            config: {},
            storedSecretFields: ["token"],
          }),
          setProviderConfig: async () => ({ success: true }),
        }),
      ],
    });
    const field = await waitFor(() => {
      const input = view.container.querySelector('input[type="password"]');
      if (!(input instanceof HTMLInputElement)) throw new Error("no field yet");
      return input;
    });
    act(() => {
      field.focus();
      fireEvent.focusIn(field);
    });
    fireEvent.change(field, { target: { value: "new-token" } });
    fireEvent.keyUp(field);
    const save = await view.findByRole("button", { name: "Save changes" });
    await waitFor(() => expect(save.hasAttribute("disabled")).toBe(false));
    fireEvent.click(save);
    await waitFor(() => expect(field.value).toBe(""));
    await waitFor(() => expect(view.queryByText(/unsaved/i)).toBeNull());
  });
});
