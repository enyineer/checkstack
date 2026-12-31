import "@checkstack/test-utils-frontend/setup";
import { describe, expect, it } from "bun:test";
import {
  act,
  mockApi,
  renderPlugin,
  waitFor,
} from "@checkstack/test-utils-frontend";
import { AnomalyApi } from "@checkstack/anomaly-common";
import { HealthCheckApi } from "@checkstack/healthcheck-common";
import type {
  EditorSavePart,
  RegisterEditorPart,
} from "@checkstack/healthcheck-common";
import { plugin } from "./plugin";

function partRecorder() {
  const parts = new Map<string, EditorSavePart>();
  const registerPart: RegisterEditorPart = (part) => {
    parts.set(part.id, part);
    return () => {
      if (parts.get(part.id) === part) parts.delete(part.id);
    };
  };
  return { parts, registerPart };
}

const TEMPLATE = {
  version: 1,
  data: { enabled: true, baselineWindow: "7d", notify: true },
};
const ASSIGNMENT = { version: 1, data: {} };

const healthCheckApi = mockApi(HealthCheckApi, {
  getStrategies: async () => [],
  getCollectors: async () => [],
  getConfiguration: async () => {
    throw new Error("not needed");
  },
});

describe("anomaly editor sections", () => {
  it("Anomaly defaults registers a part once changed and saves it with the new check id", async () => {
    const { parts, registerPart } = partRecorder();
    const view = await renderPlugin({
      plugin,
      extension: "anomaly.editor.anomaly-defaults",
      // Create mode: no saved check yet.
      extensionProps: { strategyId: "http", readOnly: false, registerPart },
      apis: [
        healthCheckApi,
        mockApi(AnomalyApi, {
          updateAnomalyConfig: async () => TEMPLATE,
        }),
      ],
    });

    expect(await view.findByText("Anomaly defaults")).toBeTruthy();
    // Clean: nothing staged, no Save button of its own.
    expect(parts.size).toBe(0);
    expect(view.queryByRole("button", { name: /save/i })).toBeNull();

    act(() => view.getAllByRole("switch")[0].click());
    await waitFor(() => expect(parts.has("anomaly.defaults")).toBe(true));
    const part = parts.get("anomaly.defaults");
    expect(part?.label).toBe("Anomaly defaults");

    await act(async () => {
      await part?.save({ configurationId: "cfg-new" });
    });
    const call = view.calls.find((c) => c.procedure === "updateAnomalyConfig");
    expect(call?.input).toMatchObject({
      configurationId: "cfg-new",
      config: { enabled: false },
    });
    // Saved: the section is clean again and unregisters.
    await waitFor(() => expect(parts.has("anomaly.defaults")).toBe(false));
  });

  it("Anomaly defaults registers nothing when read-only", async () => {
    const { parts, registerPart } = partRecorder();
    const view = await renderPlugin({
      plugin,
      extension: "anomaly.editor.anomaly-defaults",
      extensionProps: { strategyId: "http", readOnly: true, registerPart },
      apis: [healthCheckApi, mockApi(AnomalyApi, {})],
    });
    await view.findByText("Anomaly defaults");
    act(() => view.getAllByRole("switch")[0].click());
    expect(parts.size).toBe(0);
  });

  it("Anomaly exceptions saves this system's overrides through the page Save", async () => {
    const { parts, registerPart } = partRecorder();
    const view = await renderPlugin({
      plugin,
      extension: "anomaly.editor.anomaly-exceptions",
      extensionProps: {
        configurationId: "cfg-1",
        systemId: "sys-1",
        readOnly: false,
        registerPart,
      },
      apis: [
        healthCheckApi,
        mockApi(AnomalyApi, {
          getAnomalyAssignmentConfig: async () => ASSIGNMENT,
          getAnomalyConfig: async () => TEMPLATE,
          updateAnomalyAssignmentConfig: async () => ASSIGNMENT,
        }),
      ],
    });

    expect(await view.findByText("Anomaly exceptions")).toBeTruthy();
    await waitFor(() => expect(view.getAllByRole("switch").length).toBeGreaterThan(0));
    act(() => view.getAllByRole("switch")[0].click());
    await waitFor(() =>
      expect(parts.has("anomaly.exceptions:sys-1")).toBe(true),
    );

    await act(async () => {
      await parts.get("anomaly.exceptions:sys-1")?.save({ configurationId: "cfg-1" });
    });
    const call = view.calls.find(
      (c) => c.procedure === "updateAnomalyAssignmentConfig",
    );
    expect(call?.input).toMatchObject({
      systemId: "sys-1",
      configurationId: "cfg-1",
      config: { enabled: false },
    });
  });

  it("a failed settings read shows the error, never an editable form of platform defaults", async () => {
    const { registerPart } = partRecorder();
    const view = await renderPlugin({
      plugin,
      extension: "anomaly.editor.anomaly-defaults",
      extensionProps: {
        configurationId: "cfg-1",
        strategyId: "http",
        readOnly: false,
        registerPart,
      },
      apis: [
        healthCheckApi,
        mockApi(AnomalyApi, {
          getAnomalyConfig: async () => {
            throw new Error("backend down");
          },
        }),
      ],
    });
    expect(await view.findByText("Could not load the anomaly settings.")).toBeTruthy();
    expect(view.queryAllByRole("switch")).toHaveLength(0);
  });

  it("a failed exceptions read shows the error, never an editable form", async () => {
    const { registerPart } = partRecorder();
    const view = await renderPlugin({
      plugin,
      extension: "anomaly.editor.anomaly-exceptions",
      extensionProps: {
        configurationId: "cfg-1",
        systemId: "sys-1",
        readOnly: false,
        registerPart,
      },
      apis: [
        healthCheckApi,
        mockApi(AnomalyApi, {
          getAnomalyAssignmentConfig: async () => {
            throw new Error("backend down");
          },
          getAnomalyConfig: async () => TEMPLATE,
        }),
      ],
    });
    expect(await view.findByText("Could not load the anomaly exceptions.")).toBeTruthy();
    expect(view.queryAllByRole("switch")).toHaveLength(0);
  });

  it("a failed write fails the part so the page can offer Retry", async () => {
    const { parts, registerPart } = partRecorder();
    const view = await renderPlugin({
      plugin,
      extension: "anomaly.editor.anomaly-defaults",
      extensionProps: { strategyId: "http", readOnly: false, registerPart },
      apis: [
        healthCheckApi,
        mockApi(AnomalyApi, {
          updateAnomalyConfig: async () => {
            throw new Error("You cannot change this check");
          },
        }),
      ],
    });
    await view.findByText("Anomaly defaults");
    act(() => view.getAllByRole("switch")[0].click());
    await waitFor(() => expect(parts.has("anomaly.defaults")).toBe(true));
    let failure: unknown;
    await act(async () => {
      try {
        await parts.get("anomaly.defaults")?.save({ configurationId: "cfg-1" });
      } catch (error) {
        failure = error;
      }
    });
    expect(String(failure)).toContain("You cannot change this check");
    // Still staged.
    expect(parts.has("anomaly.defaults")).toBe(true);
  });
});
