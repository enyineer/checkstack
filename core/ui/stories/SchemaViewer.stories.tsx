import type { Meta, StoryObj } from "@storybook/react";
import { z } from "zod";
import { SchemaViewer } from "../src/components/SchemaViewer/SchemaViewer";

/**
 * The shared JSON Schema viewer (API reference and GitOps Kind registry). Schemas are real zod schemas converted
 * to JSON Schema the way the backend serves them, so every shape the viewer
 * must handle can be inspected without a backend.
 */
const meta: Meta = {
  title: "Components/Data/SchemaViewer",
  parameters: { layout: "padded" },
};
export default meta;
type Story = StoryObj;

function jsonSchema(schema: z.ZodType): Record<string, unknown> {
  return z.toJSONSchema(schema, {
    io: "input",
    unrepresentable: "any",
    target: "draft-2020-12",
  }) as Record<string, unknown>;
}

const Frame = ({ children }: { children: React.ReactNode }) => (
  <div className="max-w-3xl">{children}</div>
);

const Tree: z.ZodType = z.lazy(() =>
  z.object({ name: z.string(), children: z.array(Tree).optional() }),
);

export const ObjectWithRequiredAndOptional: Story = {
  render: () => (
    <Frame>
      <SchemaViewer
        ariaLabel="Input"
        schema={jsonSchema(
          z.object({
            title: z.string().min(1).max(120).describe("Short headline of the incident."),
            status: z.enum(["investigating", "identified", "monitoring"]).default("investigating"),
            systemIds: z.array(z.string().uuid()).min(1).describe("Affected systems."),
            note: z.string().nullable().describe("Nullable but required."),
            severity: z.number().int().min(1).max(5).optional(),
          }),
        )}
      />
    </Frame>
  ),
};

export const ArraysOfObjectsAndNestedArrays: Story = {
  render: () => (
    <Frame>
      <SchemaViewer
        ariaLabel="Output"
        schema={jsonSchema(
          z.object({
            items: z.array(z.object({ id: z.string(), tags: z.array(z.string()) })),
            matrix: z.array(z.array(z.number())),
            total: z.number(),
          }),
        )}
      />
    </Frame>
  ),
};

export const UnionsAndDiscriminatedUnions: Story = {
  render: () => (
    <Frame>
      <SchemaViewer
        ariaLabel="Input"
        schema={jsonSchema(
          z.object({
            either: z.union([z.string(), z.number()]),
            action: z.discriminatedUnion("type", [
              z.object({ type: z.literal("email"), to: z.string().email() }),
              z.object({ type: z.literal("webhook"), url: z.string().url(), retries: z.number().default(3) }),
            ]),
          }),
        )}
      />
    </Frame>
  ),
};

export const RecordsAndEnums: Story = {
  render: () => (
    <Frame>
      <SchemaViewer
        ariaLabel="Input"
        schema={jsonSchema(
          z.object({
            labels: z.record(z.string(), z.string()),
            config: z.record(z.string(), z.unknown()),
            level: z.enum(["a", "b", "c", "d", "e", "f", "g", "h", "i", "j"]),
          }),
        )}
      />
    </Frame>
  ),
};

export const RecursiveSchema: Story = {
  render: () => (
    <Frame>
      <SchemaViewer ariaLabel="Output" schema={jsonSchema(Tree)} />
    </Frame>
  ),
};

export const EmptyAndMissing: Story = {
  render: () => (
    <Frame>
      <div className="space-y-4">
        <SchemaViewer ariaLabel="Input" schema={null} emptyText="This endpoint takes no input." />
        <SchemaViewer ariaLabel="Output" schema={jsonSchema(z.object({}))} />
      </div>
    </Frame>
  ),
};

