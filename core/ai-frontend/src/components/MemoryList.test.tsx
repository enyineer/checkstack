import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import {
  cleanup,
  mockApi,
  renderPlugin,
  userPersona,
} from "@checkstack/test-utils-frontend";
import { AiApi, aiAccess } from "@checkstack/ai-common";
import { MemoryList } from "./MemoryList";

afterEach(() => cleanup());

describe("MemoryList", () => {
  it("shows a failed read as an error, never as no memories", async () => {
    const view = await renderPlugin({
      ui: <MemoryList systemId="s1" />,
      as: userPersona({ rules: [aiAccess.memoryRead.qualifiedId] }),
      apis: [
        mockApi(AiApi, {
          listMemories: async () => {
            throw new Error("backend down");
          },
        }),
      ],
    });
    expect(await view.findByText("Could not load the memories.")).toBeTruthy();
    expect(view.queryByText("No memories yet")).toBeNull();
  });

  it("shows the empty state for a ready, empty list", async () => {
    const view = await renderPlugin({
      ui: <MemoryList />,
      as: userPersona({ rules: [aiAccess.memoryRead.qualifiedId] }),
      apis: [mockApi(AiApi, { listMemories: async () => ({ memories: [] }) })],
    });
    expect(await view.findByText("No memories yet")).toBeTruthy();
  });

  it("renders nothing and calls nothing for a caller who may not read memories", async () => {
    const view = await renderPlugin({
      ui: <MemoryList />,
      as: userPersona({ rules: [] }),
      apis: [mockApi(AiApi, {})],
    });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(view.queryByText("No memories yet")).toBeNull();
    expect(view.calls.filter((call) => call.procedure === "listMemories")).toEqual([]);
  });
});
