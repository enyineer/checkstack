import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import { cleanup, mockApi, renderPlugin, userPersona, waitFor } from "@checkstack/test-utils-frontend";
import { TelemetryApi, telemetryAccess } from "@checkstack/telemetry-common";
import { AddSourceHint } from "./AddSourceHint";

afterEach(() => cleanup());

const api = mockApi(TelemetryApi, { listSources: async () => ({ sources: [] }) });

describe("AddSourceHint: an empty stream is no dead end (DEF-20)", () => {
  it("offers to create a source to a stream nothing sends to", async () => {
    const view = await renderPlugin({
      ui: <AddSourceHint signal="logs" streamId="s1" />,
      apis: [api],
    });
    expect(await view.findByText("No source sends to this stream yet")).toBeTruthy();
    expect(view.getByRole("button", { name: "New source" })).toBeTruthy();
  });

  it("shows nothing to a reader who may not add one", async () => {
    const view = await renderPlugin({
      ui: <AddSourceHint signal="logs" streamId="s1" />,
      as: userPersona({ rules: [telemetryAccess.read.qualifiedId] }),
      apis: [api],
    });
    await waitFor(() => expect(view.calls.length).toBeGreaterThan(0));
    expect(view.container.textContent).toBe("");
  });
});
