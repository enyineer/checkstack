import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import { act, cleanup, fireEvent, render } from "@checkstack/test-utils-frontend";
import type { ChannelFilter } from "@checkstack/notification-common";
import { UserChannelCard } from "./UserChannelCard";
import { channelFilterSummary } from "./channelFilter.logic";

afterEach(() => cleanup());

const PHONE: ChannelFilter = { send: "on-call", minImportance: "info", includeRecoveries: false };
const ALL: ChannelFilter = { send: "everything", minImportance: "info", includeRecoveries: true };

function phoneCard({ filter, saved }: { filter: ChannelFilter; saved: ChannelFilter[] }) {
  const nothing = async () => {};
  return (
    <UserChannelCard
      channel={{
        strategyId: "voice.voice",
        displayName: "Phone call",
        contactResolution: { type: "user-config" },
        enabled: true,
        isConfigured: true,
        storedUserSecretFields: [],
        filter,
      }}
      onToggle={nothing}
      onConnect={nothing}
      onDisconnect={nothing}
      onSaveConfig={nothing}
      onSaveFilter={async (_id, next) => {
        saved.push(next);
      }}
      onTest={async () => ({ success: true })}
    />
  );
}

describe("what a channel card sends", () => {
  it("names the choice on the closed card and explains on-call alerts when opened", async () => {
    const view = render(phoneCard({ filter: PHONE, saved: [] }));
    expect(view.getByText("On-call alerts only")).toBeTruthy();
    fireEvent.click(view.getByRole("button", { name: "Channel settings" }));
    expect(await view.findByText(/On-call alerts always come through/)).toBeTruthy();
    expect(view.getByRole("combobox", { name: "What to send here" })).toBeTruthy();
    // Nothing else to choose while only on-call alerts are sent.
    expect(view.queryByText("Also tell me when it is over")).toBeNull();
    expect(view.queryByText("Minimum importance")).toBeNull();
  });

  it("saves a changed recovery switch", async () => {
    const saved: ChannelFilter[] = [];
    const view = render(phoneCard({ filter: ALL, saved }));
    fireEvent.click(view.getByRole("button", { name: "Channel settings" }));
    fireEvent.click(await view.findByRole("switch", { name: "Also tell me when it is over" }));
    await act(async () => {
      fireEvent.click(view.getByRole("button", { name: "Save changes" }));
    });
    expect(saved).toEqual([{ ...ALL, includeRecoveries: false }]);
  });

  it("summarizes only what differs from everything", () => {
    expect(channelFilterSummary({ filter: ALL })).toBeUndefined();
    expect(channelFilterSummary({ filter: PHONE })).toBe("On-call alerts only");
    expect(channelFilterSummary({ filter: { ...ALL, minImportance: "critical" } })).toBe("Critical only");
    expect(
      channelFilterSummary({ filter: { ...ALL, minImportance: "warning", includeRecoveries: false } }),
    ).toBe("Warnings and critical only. Nothing when it is over");
  });
});
