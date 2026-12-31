import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import { useState } from "react";
import { fireEvent } from "@testing-library/react";
import { testPluginMetadata } from "@checkstack/common";
import { createFrontendPlugin, createSlotExtension } from "@checkstack/frontend-api";
import { hostPluginRegistry } from "@checkstack/frontend-api/host";
import { cleanup, mockApi, renderPlugin, waitFor } from "@checkstack/test-utils-frontend";
import {
  CreateStreamSlot,
  TelemetryApi,
  type SourceTypeDescriptor,
} from "@checkstack/telemetry-common";
import type { BindingSelection } from "../lib/binding-editor.logic";
import { BindingEditor } from "./BindingEditor";

afterEach(() => {
  cleanup();
  hostPluginRegistry.reset();
});

const descriptor = {
  id: "demo.push",
  ownerPluginId: "demo",
  displayName: "Push",
  description: "",
  signals: ["logs"],
  modes: ["push"],
  configSchema: {},
  supportsSatellite: false,
} satisfies SourceTypeDescriptor;

function Harness() {
  const [selection, setSelection] = useState<BindingSelection>({ logs: null });
  return (
    <>
      <BindingEditor descriptor={descriptor} selection={selection} onChange={setSelection} />
      <p data-testid="selected">{selection.logs ?? "none"}</p>
    </>
  );
}

describe("BindingEditor: a source without streams is no dead end (DEF-20)", () => {
  it("creates a stream from the row and picks it", async () => {
    hostPluginRegistry.register(
      createFrontendPlugin({
        metadata: testPluginMetadata({ pluginId: "logs-test" }),
        extensions: [
          createSlotExtension(CreateStreamSlot, {
            id: "logs-test.create",
            // The gate of any procedure works here; an administrator passes it.
            metadata: {
              signal: "logs",
              gate: { procedure: TelemetryApi.contract.createSource },
            },
            component: ({ onCreated, onOpenChange }) => (
              <button
                type="button"
                onClick={() => {
                  onCreated({ id: "stream-9", name: "New logs" });
                  onOpenChange(false);
                }}
              >
                finish the dialog
              </button>
            ),
          }),
        ],
      }),
    );
    const view = await renderPlugin({
      ui: <Harness />,
      apis: [mockApi(TelemetryApi, { listBindableStreams: async () => ({ streams: [] }) })],
    });
    expect(await view.findByText("There is no log stream you can use yet.")).toBeTruthy();
    fireEvent.click(view.getByRole("button", { name: "New log stream" }));
    fireEvent.click(await view.findByText("finish the dialog"));
    await waitFor(() => expect(view.getByTestId("selected").textContent).toBe("stream-9"));
    // By its name, although the list of streams does not hold it yet.
    expect(view.getByRole("combobox").textContent).toContain("New logs");
  });
});
