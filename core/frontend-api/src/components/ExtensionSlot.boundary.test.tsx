import { testPluginMetadata } from "@checkstack/common";
import "@checkstack/test-dom-setup";
import { afterEach, beforeEach, describe, expect, it, spyOn } from "bun:test";
import { render } from "@testing-library/react";
import { createFrontendPlugin, createSlotExtension } from "../plugin";
import { hostPluginRegistry } from "../plugin-registry";
import { createSlot } from "../slots";
import { ExtensionSlot } from "./ExtensionSlot";

const BoundarySlot = createSlot({ plugin: { pluginId: "test-plugin" }, id: "boundary" });

describe("eager slot components", () => {
  beforeEach(() => hostPluginRegistry.reset());
  afterEach(() => hostPluginRegistry.reset());

  it("a throwing filler does not take down the slot or its siblings", () => {
    const Boom = () => {
      throw new Error("filler exploded");
    };
    const Fine = () => <p>sibling ok</p>;
    hostPluginRegistry.register(
      createFrontendPlugin({
        metadata: testPluginMetadata({ pluginId: "a" }),
        extensions: [
          createSlotExtension(BoundarySlot, { id: "a.boom", component: Boom }),
        ],
      }),
    );
    hostPluginRegistry.register(
      createFrontendPlugin({
        metadata: testPluginMetadata({ pluginId: "b" }),
        extensions: [
          createSlotExtension(BoundarySlot, { id: "b.fine", component: Fine }),
        ],
      }),
    );
    const error = spyOn(console, "error").mockImplementation(() => {});
    try {
      const view = render(
        <div>
          <p>host stays</p>
          <ExtensionSlot slot={BoundarySlot} />
        </div>,
      );
      expect(view.getByText("host stays")).toBeDefined();
      expect(view.getByText("sibling ok")).toBeDefined();
      expect(view.getByRole("alert")).toBeDefined();
      // The report names the owning plugin and the extension.
      expect(
        error.mock.calls.some((call) => String(call[0]).includes("a: a.boom")),
      ).toBe(true);
    } finally {
      error.mockRestore();
    }
  });
});
