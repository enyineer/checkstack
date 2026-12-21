import { describe, expect, test } from "bun:test";
import { z } from "zod";
import {
  toInputJsonSchema,
  toJsonSchema,
  secret,
} from "@checkstack/backend-api";
import type { RegisteredAiTool } from "@checkstack/ai-backend-api";
import { serializeTool, serializeTools } from "./serializer";

describe("serializeTool", () => {
  const inputSchema = z.object({ status: z.string().optional() });
  const tool: RegisteredAiTool = {
    name: "incident.list",
    title: "Test tool",
    description: "List incidents.",
    effect: "read",
    input: inputSchema,
    requiredAccessRules: ["incident.incident.read"],
    execute: () => Promise.resolve({}),
  };

  test("produces the SAME JSON Schema as toInputJsonSchema (no second serializer drift)", () => {
    const descriptor = serializeTool({ tool });
    // The serializer must wrap the platform's input-mode serializer verbatim.
    expect(descriptor.inputSchema).toEqual(toInputJsonSchema(inputSchema));
  });

  test("does not list defaulted input fields as required, but keeps them in output schemas", () => {
    // Strict MCP clients validate arguments against this schema client-side, so
    // a field the server defaults must not be advertised as required.
    const shape = z.object({
      automationId: z.string(),
      limit: z.number().default(50),
      offset: z.number().default(0),
    });
    const defaulted: RegisteredAiTool = {
      ...tool,
      input: shape,
      output: shape,
    };
    const descriptor = serializeTool({ tool: defaulted });
    expect((descriptor.inputSchema as { required?: string[] }).required).toEqual([
      "automationId",
    ]);
    // Output mode is unchanged: a parsed result always carries the defaults.
    expect(
      (descriptor.outputSchema as { required?: string[] }).required,
    ).toEqual(["automationId", "limit", "offset"]);
    expect(descriptor.outputSchema).toEqual(toJsonSchema(shape));
  });

  test("carries name, description, effect, and requiredAccessRules", () => {
    const descriptor = serializeTool({ tool });
    expect(descriptor.name).toBe("incident.list");
    expect(descriptor.description).toBe("List incidents.");
    expect(descriptor.effect).toBe("read");
    expect(descriptor.requiredAccessRules).toEqual(["incident.incident.read"]);
  });

  test("includes outputSchema only when the tool declares an output", () => {
    expect(serializeTool({ tool }).outputSchema).toBeUndefined();
    const withOutput: RegisteredAiTool = {
      ...tool,
      output: z.object({ count: z.number() }),
    };
    expect(serializeTool({ tool: withOutput }).outputSchema).toEqual(
      toJsonSchema(z.object({ count: z.number() })),
    );
  });

  test("serializes a tool whose schema has Date fields (no throw)", () => {
    // Regression for "The assistant hit an error: Date cannot be represented in
    // JSON Schema": tools that read timestamped resources (incidents, health
    // checks, anomalies) carry `z.date()` fields. Projecting the tool list must
    // not throw - it runs on every chat turn before the model is even called.
    const dateTool: RegisteredAiTool = {
      name: "incident.get",
      title: "Test tool",
      description: "Get an incident.",
      effect: "read",
      input: z.object({ id: z.string() }),
      output: z.object({ id: z.string(), createdAt: z.date() }),
      requiredAccessRules: ["incident.incident.read"],
      execute: () => Promise.resolve({}),
    };
    const descriptor = serializeTool({ tool: dateTool });
    const out = descriptor.outputSchema as {
      properties: Record<string, Record<string, unknown>>;
    };
    expect(out.properties.createdAt?.type).toBe("string");
    expect(out.properties.createdAt?.format).toBe("date-time");
  });

  test("serializes z.date() and z.coerce.date() INPUT fields as date-time strings", () => {
    // slo.getDailySnapshots-style inputs: the same serializer MCP tools/list uses.
    const tool: RegisteredAiTool = {
      name: "slo.getDailySnapshots",
      title: "Test tool",
      description: "Daily trend.",
      effect: "read",
      input: z.object({
        startDate: z.coerce.date(),
        endDate: z.date(),
        since: z.coerce.date().optional(),
      }),
      requiredAccessRules: [],
      execute: () => Promise.resolve({}),
    };
    const input = serializeTool({ tool }).inputSchema as {
      type: string;
      properties: Record<string, Record<string, unknown>>;
    };
    expect(input.type).toBe("object");
    for (const key of ["startDate", "endDate", "since"]) {
      expect(input.properties[key]?.type).toBe("string");
      expect(input.properties[key]?.format).toBe("date-time");
    }
  });

  test("never emits a secret VALUE into the descriptor", () => {
    // A tool whose input has an x-secret field: the schema describes the field
    // but the descriptor must never contain a concrete secret value.
    const secretTool: RegisteredAiTool = {
      name: "thing.configure",
      title: "Test tool",
      description: "Configure a thing.",
      effect: "read",
      input: z.object({ apiKey: secret() }),
      requiredAccessRules: ["ai.tools.manage"],
      execute: () => Promise.resolve({}),
    };
    const serialized = JSON.stringify(serializeTool({ tool: secretTool }));
    // The descriptor is pure schema metadata — it carries no runtime values.
    expect(serialized).not.toContain("super-secret");
    // The x-secret marker IS preserved (so transports can mask), but no value.
    expect(serialized).toContain("x-secret");
  });
});

describe("serializeTools", () => {
  test("serializes each tool", () => {
    const tools: RegisteredAiTool[] = [
      {
        name: "a.one",
        title: "Test tool",
        description: "a",
        effect: "read",
        input: z.object({}),
        requiredAccessRules: [],
        execute: () => Promise.resolve({}),
      },
      {
        name: "b.two",
        title: "Test tool",
        description: "b",
        effect: "mutate",
        input: z.object({}),
        requiredAccessRules: ["b.x.manage"],
        execute: () => Promise.resolve({}),
      },
    ];
    expect(serializeTools({ tools }).map((d) => d.name)).toEqual([
      "a.one",
      "b.two",
    ]);
  });
});
