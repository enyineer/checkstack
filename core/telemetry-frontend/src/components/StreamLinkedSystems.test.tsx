import "@checkstack/test-utils-frontend/setup";
import { describe, it, expect, mock } from "bun:test";
import { fireEvent } from "@testing-library/react";
import { StreamSettingsPage } from "./StreamSettingsPage";
import { renderPlugin } from "@checkstack/test-utils-frontend";
import {
  StreamLinkedSystems,
  type StreamLinkedSystemsProps,
} from "./StreamLinkedSystems";

const base = (over: Partial<StreamLinkedSystemsProps>): StreamLinkedSystemsProps => ({
  streamId: "s1",
  accessResourceType: "logstream.stream",
  links: { state: "ready", refetch: () => {} },
  savedSystemIds: [],
  onSave: async () => {},
  canManage: true,
  allowAnyReadable: true,
  serviceNames: [],
  serviceNamesLoading: false,
  description: "Link it.",
  ...over,
});

describe("StreamLinkedSystems", () => {
  it("renders nothing when the links read is denied", async () => {
    const { container } = await renderPlugin({
      ui: (
      <StreamSettingsPage>
        <StreamLinkedSystems {...base({ links: { state: "denied", refetch: () => {} } })} />
      </StreamSettingsPage>
      ),
    });
    expect(container.textContent).toBe("");
  });

  it("shows a retryable error instead of seeding an empty draft when the read failed", async () => {
    const refetch = mock(() => {});
    const { getByRole } = await renderPlugin({
      ui: (
      <StreamSettingsPage>
        <StreamLinkedSystems
        {...base({ links: { state: "error", error: new Error("boom"), refetch } })}
      />
      </StreamSettingsPage>
      ),
    });
    fireEvent.click(getByRole("button", { name: /try again/i }));
    expect(refetch).toHaveBeenCalledTimes(1);
  });
});
