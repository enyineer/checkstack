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
  it("says why phone calls are not working and offers a test", async () => {
    const tested: unknown[] = [];
    const view = await renderPlugin({
      plugin: voicePlugin,
      ui: <ProviderSection />,
      apis: [
        mockApi(VoiceApi, {
          listProviders: async () => ({ providers: [] }),
          getProviderHealth: async () => ({
            broken: {
              providerId: provider.id,
              providerName: provider.displayName,
              stage: "sign-in",
              reason: "The sign-in was rejected.",
              since: "2026-01-01T10:00:00.000Z",
              failedAlertCalls: 2,
              problemId: "p1",
            },
          }),
          testProviderConnection: async (input) => {
            tested.push(input);
            return { ok: false, message: "Still rejected." };
          },
        }),
      ],
    });
    await view.findByText("Phone calls are not working");
    expect(view.container.textContent).toContain("The sign-in was rejected.");
    expect(view.container.textContent).toContain("2 alert calls failed.");
    expect(
      view.getByRole("link", { name: "View problem" }).getAttribute("href"),
    ).toContain("p1");
    const button = view.getByRole("button", { name: "Test" });
    await waitFor(() => expect(button.hasAttribute("disabled")).toBe(false));
    fireEvent.click(button);
    await view.findByText("Still rejected.");
    expect(tested).toEqual([{ providerId: provider.id }]);
  });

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
          getProviderHealth: async () => ({}),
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
