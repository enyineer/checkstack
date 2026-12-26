import { describe, expect, it } from "bun:test";
import { FEDERATION_EDITOR_KEY } from "@checkstack/frontend-api/host/federation-shared";
import { createDevEditorShare } from "./dev-editor-share";

describe("createDevEditorShare", () => {
  it("registers the host's editor module once, in dev", async () => {
    const editor = { CodeEditor: "the host editor" };
    const registered: Array<Record<string, { lib: () => unknown; shareConfig: unknown }>> = [];
    let imports = 0;
    const ensure = createDevEditorShare({
      isDev: true,
      importEditor: async () => {
        imports++;
        return editor;
      },
      registerShared: (shared) => registered.push(shared),
    });

    await ensure();
    await ensure();

    expect(imports).toBe(1);
    expect(registered).toHaveLength(1);
    const share = registered[0][FEDERATION_EDITOR_KEY];
    expect(share.lib()).toBe(editor);
    expect(share.shareConfig).toEqual({ singleton: true, requiredVersion: false });
  });

  it("does nothing outside dev, where the build config provides the share", async () => {
    let calls = 0;
    const ensure = createDevEditorShare({
      isDev: false,
      importEditor: async () => {
        calls++;
        return {};
      },
      registerShared: () => {
        calls++;
      },
    });
    await ensure();
    expect(calls).toBe(0);
  });
});
