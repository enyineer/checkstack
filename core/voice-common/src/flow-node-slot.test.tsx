import { describe, expect, it } from "bun:test";
import { definePluginMetadata, testPluginMetadata } from "@checkstack/common";
import { extensionScope } from "@checkstack/frontend-api";
import {
  FlowNodeEditorSlot,
  defineFlowNodeEditor,
  type FlowNodeEditorProps,
} from "./flow-node-slot";
import {
  createFlowNodeCatalog,
  paletteItemsOf,
  type FlowNodeTypeInfo,
} from "./flow-node-type";
import { newFlowNode } from "./graph";

const pluginMetadata = definePluginMetadata(testPluginMetadata({ pluginId: "flowtest" }));

const info = (overrides: Partial<FlowNodeTypeInfo> = {}): FlowNodeTypeInfo => ({
  id: "flowtest.menu",
  pluginId: "flowtest",
  label: "Spoken menu",
  ports: [{ source: "fixed", port: "next", label: "Then" }],
  asksCaller: false,
  textFields: [],
  idBase: "menu",
  configVersion: 1,
  defaultConfig: { message: "" },
  variants: [],
  configSchema: {},
  ...overrides,
});

describe("defineFlowNodeEditor", () => {
  it("qualifies the local id with the plugin and fills the slot's metadata", () => {
    const Editor = (_props: FlowNodeEditorProps) => null;
    const extension = defineFlowNodeEditor({
      scope: extensionScope({ plugin: pluginMetadata }),
      id: "menu",
      component: Editor,
      summary: ({ node }) => `Menu ${String(node.message)}`,
    });
    expect(extension.slot).toBe(FlowNodeEditorSlot);
    expect(extension.id).toBe("flowtest.menu.editor");
    expect(extension.metadata?.nodeTypeId).toBe("flowtest.menu");
    expect(
      extension.metadata?.summary?.({
        node: { id: "m", type: "flowtest.menu", message: "hi" },
        locale: "en",
      }),
    ).toBe("Menu hi");
  });

  it("leaves the summary out when the plugin gives none (the editor falls back to the node type's text field)", () => {
    const extension = defineFlowNodeEditor({
      scope: extensionScope({ plugin: pluginMetadata }),
      id: "menu",
      component: () => null,
    });
    expect(extension.metadata && "summary" in extension.metadata).toBe(false);
  });
});

describe("node types from the catalog", () => {
  it("stamps a new node with the node type's config version, so an older stored node can be told apart", () => {
    const catalog = createFlowNodeCatalog({
      types: [info({ configVersion: 3 })],
    });
    expect(
      newFlowNode({ type: "flowtest.menu", graph: { nodes: [] }, catalog }),
    ).toEqual({
      id: "menu",
      type: "flowtest.menu",
      configVersion: 3,
      message: "",
    });
    const first = createFlowNodeCatalog({ types: [info()] });
    expect(
      "configVersion" in
        newFlowNode({
          type: "flowtest.menu",
          graph: { nodes: [] },
          catalog: first,
        }),
    ).toBe(false);
  });

  it("refuses to make a node of a type nobody installed", () => {
    expect(() =>
      newFlowNode({
        type: "gone.type",
        graph: { nodes: [] },
        catalog: createFlowNodeCatalog({ types: [] }),
      }),
    ).toThrow('Unknown flow node type "gone.type"');
  });

  it("orders the palette by `order`, then label, and lists every variant of a type that has some", () => {
    const catalog = createFlowNodeCatalog({
      types: [
        info({ id: "b.late", label: "Zeta" }),
        info({ id: "a.early", label: "Alpha", order: 1 }),
        info({
          id: "c.variants",
          label: "Choice",
          order: 5,
          variants: [
            { key: "yes", label: "Yes", config: { answer: true } },
            { key: "no", label: "No", config: { answer: false } },
          ],
        }),
      ],
    });
    expect(
      paletteItemsOf({ catalog }).map((item) => [item.key, item.label]),
    ).toEqual([
      ["a.early", "Alpha"],
      ["c.variants#yes", "Yes"],
      ["c.variants#no", "No"],
      ["b.late", "Zeta"],
    ]);
  });
});
