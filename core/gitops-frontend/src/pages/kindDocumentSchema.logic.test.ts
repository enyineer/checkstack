import { describe, expect, it } from "bun:test";
import { buildSchemaTree } from "@checkstack/common";
import type { KindDescription } from "@checkstack/gitops-common";
import { buildKindDisplaySchema } from "./kindDocumentSchema.logic";

const kind = {
  kind: "System",
  documentSchema: {
    type: "object",
    properties: {
      apiVersion: { const: "v1" },
      metadata: { type: "object", properties: { name: { type: "string" } } },
      spec: {
        type: "object",
        properties: {
          fields: { type: "object", additionalProperties: {}, description: "Custom fields." },
          groups: { type: "array", items: { type: "string" } },
        },
      },
    },
  },
  extensions: [
    {
      namespace: "groups",
      plugin: { id: "catalog", title: "Systems" },
      docs: { summary: "Put the system into groups." },
    },
    { namespace: "missing", plugin: { id: "x", title: "X" } },
  ],
} as unknown as KindDescription;

describe("buildKindDisplaySchema", () => {
  it("marks extension namespaces with the contributing plugin", () => {
    const tree = buildSchemaTree({ schema: buildKindDisplaySchema({ kind }) });
    const spec = tree.properties?.find((p) => p.name === "spec")?.node;
    const groups = spec?.properties?.find((p) => p.name === "groups")?.node;
    expect(groups?.addedBy).toBe("Systems");
    expect(groups?.description).toBe("Put the system into groups.");
  });

  it("shows a free-form record as Record<string, unknown> with its description", () => {
    const tree = buildSchemaTree({ schema: buildKindDisplaySchema({ kind }) });
    const spec = tree.properties?.find((p) => p.name === "spec")?.node;
    const fields = spec?.properties?.find((p) => p.name === "fields")?.node;
    expect(fields?.typeLabel).toBe("Record<string, unknown>");
    expect(fields?.description).toBe("Custom fields.");
  });

  it("returns the document unchanged when there is no spec", () => {
    const bare = { documentSchema: { type: "object" }, extensions: [] } as unknown as KindDescription;
    expect(buildKindDisplaySchema({ kind: bare })).toEqual({ type: "object" });
  });
});
