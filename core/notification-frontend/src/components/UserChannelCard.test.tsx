import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import { act, cleanup, fireEvent, render } from "@checkstack/test-utils-frontend";
import { browserTimeZone } from "@checkstack/common";
import { UserChannelCard, type UserDeliveryChannel } from "./UserChannelCard";

afterEach(() => cleanup());

const URL_LABEL = /Webhook URL/;
const TYPED_URL = "https://hooks.slack.com/services/T0/B0/new";

const channel = (over: Partial<UserDeliveryChannel> = {}): UserDeliveryChannel => ({
  strategyId: "notification-slack.slack",
  displayName: "Slack",
  contactResolution: { type: "user-config" },
  enabled: true,
  isConfigured: false,
  storedUserSecretFields: [],
  filter: { send: "everything", minImportance: "info", includeRecoveries: true },
  userConfigSchema: {
    type: "object",
    properties: {
      webhookUrl: { type: "string", title: "Webhook URL", format: "uri", "x-secret": true },
      nickname: { type: "string", title: "Nickname" },
    },
    required: ["webhookUrl"],
  },
  ...over,
});

/** What the server answers once a URL is stored: the URL itself is left out. */
const stored = channel({
  isConfigured: true,
  userConfig: { nickname: "ops" },
  storedUserSecretFields: ["webhookUrl"],
});

function card({
  value,
  onSaveConfig,
}: {
  value: UserDeliveryChannel;
  onSaveConfig: (strategyId: string, config: Record<string, unknown>) => Promise<void>;
}) {
  const nothing = async () => {};
  return (
    <UserChannelCard
      channel={value}
      onToggle={nothing}
      onConnect={nothing}
      onDisconnect={nothing}
      onSaveConfig={onSaveConfig}
      onSaveFilter={nothing}
      onTest={async () => ({ success: true })}
    />
  );
}

/** Type into a controlled input (Bun + React quirk, see storedSecretMarker.test.tsx). */
const typeInto = ({ input, value }: { input: HTMLElement; value: string }) => {
  act(() => {
    input.focus();
    fireEvent.focusIn(input);
  });
  fireEvent.change(input, { target: { value } });
  fireEvent.keyUp(input);
};

const inputValue = (input: HTMLElement) => (input instanceof HTMLInputElement ? input.value : undefined);

async function openTypeAndSave({
  value,
  onSaveConfig,
}: Parameters<typeof card>[0]) {
  const view = render(card({ value, onSaveConfig }));
  fireEvent.click(view.getByRole("button", { name: "Channel settings" }));
  typeInto({ input: await view.findByLabelText(URL_LABEL), value: TYPED_URL });
  const save = await view.findByRole("button", { name: "Save changes" });
  await act(async () => {
    fireEvent.click(save);
  });
  return view;
}

describe("UserChannelCard secret settings", () => {
  it("shows no changes and a blank field after a typed URL is saved", async () => {
    const saved: Record<string, unknown>[] = [];
    const onSaveConfig = async (_id: string, config: Record<string, unknown>) => {
      saved.push(config);
    };
    const view = await openTypeAndSave({
      value: channel({ userConfig: { nickname: "ops" } }),
      onSaveConfig,
    });
    expect(saved).toEqual([{ webhookUrl: TYPED_URL, nickname: "ops" }]);

    view.rerender(card({ value: stored, onSaveConfig }));
    expect(await view.findByRole("button", { name: "No changes" })).toBeTruthy();
    expect(view.queryByText("Unsaved changes")).toBeNull();
    expect(inputValue(view.getByLabelText(URL_LABEL))).toBe("");
  });

  it("keeps the typed URL when the save fails", async () => {
    const view = await openTypeAndSave({
      value: stored,
      onSaveConfig: async () => {
        throw new Error("offline");
      },
    });
    expect(view.getByText("Unsaved changes")).toBeTruthy();
    expect(inputValue(view.getByLabelText(URL_LABEL))).toBe(TYPED_URL);
  });

  it("keeps what is typed while the save is still running", async () => {
    let finish = () => {};
    const view = await openTypeAndSave({
      value: stored,
      onSaveConfig: () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    });
    const newer = `${TYPED_URL}er`;
    typeInto({ input: view.getByLabelText(URL_LABEL), value: newer });
    await act(async () => finish());
    expect(inputValue(view.getByLabelText(URL_LABEL))).toBe(newer);
    expect(view.getByText("Unsaved changes")).toBeTruthy();
  });
});

describe("UserChannelCard switch", () => {
  const nothing = async () => {};
  const view = (value: UserDeliveryChannel, onToggle: () => Promise<void>) => (
    <UserChannelCard
      channel={value}
      onToggle={onToggle}
      onConnect={nothing}
      onDisconnect={nothing}
      onSaveConfig={nothing}
      onSaveFilter={async () => {}}
      onTest={async () => ({ success: true })}
    />
  );
  const off = channel({ enabled: false, isConfigured: true });

  it("goes back to the stored value when the change fails", async () => {
    const screen = render(
      view(off, async () => {
        throw new Error("offline");
      }),
    );
    await act(async () => {
      fireEvent.click(screen.getByRole("switch"));
    });
    expect(screen.getByRole("switch").getAttribute("aria-checked")).toBe("false");
    expect(screen.getByText("Off")).toBeTruthy();
  });

  it("shows the new value while saving and follows the server afterwards", async () => {
    const screen = render(view(off, nothing));
    await act(async () => {
      fireEvent.click(screen.getByRole("switch"));
    });
    expect(screen.getByRole("switch").getAttribute("aria-checked")).toBe("true");
    screen.rerender(view({ ...off, enabled: true }, nothing));
    // Changed elsewhere: the card follows.
    screen.rerender(view(off, nothing));
    expect(screen.getByRole("switch").getAttribute("aria-checked")).toBe("false");
  });
});

describe("UserChannelCard time zone", () => {
  it("offers the browser's zone for an empty field and saves it", async () => {
    const saved: Record<string, unknown>[] = [];
    const view = render(
      card({
        value: channel({
          userConfig: { nickname: "ops" },
          userConfigSchema: {
            type: "object",
            properties: {
              nickname: { type: "string", title: "Nickname" },
              timeZone: { type: "string", title: "Time zone", "x-time-zone": true },
            },
          },
        }),
        onSaveConfig: async (_id, config) => void saved.push(config),
      }),
    );
    fireEvent.click(view.getByRole("button", { name: "Channel settings" }));
    await act(async () => {
      fireEvent.click(
        await view.findByRole("button", { name: "Save changes" }),
      );
    });
    expect(saved).toEqual([
      { nickname: "ops", timeZone: browserTimeZone() },
    ]);
  });

  it("is a suggestion, not an unsaved change, before a first setup", () => {
    const view = render(
      card({
        value: channel({
          userConfig: undefined,
          userConfigSchema: {
            type: "object",
            properties: {
              timeZone: { type: "string", title: "Time zone", "x-time-zone": true },
            },
          },
        }),
        onSaveConfig: async () => {},
      }),
    );
    fireEvent.click(view.getByRole("button", { name: "Channel settings" }));
    expect(view.queryByText(/unsaved changes/i)).toBeNull();
  });
});
