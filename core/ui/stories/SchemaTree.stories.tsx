import type { Meta, StoryObj } from "@storybook/react";
import { z } from "zod";
import { buildSchemaTree, parseJsonSchema } from "@checkstack/common";
import {
  NodeBody,
  SchemaTree,
} from "../src/components/SchemaViewer/SchemaTree";

/**
 * The tree behind the schema viewer: the root type line plus its nested
 * children. Use `SchemaViewer` for the full panel (tabs, copy); these stories
 * show the bare tree and its children list.
 */
const meta: Meta = {
  title: "Components/Data/SchemaTree",
  parameters: { layout: "padded" },
};
export default meta;
type Story = StoryObj;

const schema = z.object({
  title: z.string().min(1).describe("Short headline of the incident."),
  severity: z.enum(["low", "high"]),
  tags: z.array(z.string()).optional(),
  owner: z.object({ name: z.string(), email: z.string().optional() }),
});

function rootNode() {
  const json = z.toJSONSchema(schema, {
    io: "input",
    unrepresentable: "any",
    target: "draft-2020-12",
  }) as Record<string, unknown>;
  return buildSchemaTree({ schema: parseJsonSchema(json) });
}

export const Tree: Story = {
  render: () => (
    <div className="max-w-3xl">
      <SchemaTree root={rootNode()} openDepth={2} />
    </div>
  ),
};

export const CollapsedTree: Story = {
  render: () => (
    <div className="max-w-3xl">
      <SchemaTree root={rootNode()} openDepth={0} />
    </div>
  ),
};

export const ChildrenOnly: Story = {
  render: () => (
    <div className="max-w-3xl">
      <NodeBody node={rootNode()} openDepth={1} depth={0} />
    </div>
  ),
};
