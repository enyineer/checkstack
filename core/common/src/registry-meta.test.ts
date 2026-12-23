import { describe, expect, it } from "bun:test";
import { Versioned } from "./config-versioning";
import { z } from "zod";
import {
  compareRegistryEntries,
  readCapability,
  registryMetaDtoSchema,
  toRegistryMetaDto,
} from "./registry-meta";
import { defineMessages } from "./text";
import type { RegistryDefinition } from "./registry-definition";

const messages = defineMessages({
  plugin: { pluginId: "demo" },
  messages: { name: "Demo", why: "Use the new one" },
});

const base: RegistryDefinition = {
  id: "demo",
  label: messages.name,
  config: new Versioned({ version: 1, schema: z.object({}) }),
};

describe("toRegistryMetaDto", () => {
  it("resolves every Text to a string and keeps the optional metadata", () => {
    const dto = toRegistryMetaDto({
      id: "plugin.demo",
      definition: {
        ...base,
        description: "plain",
        docsUrl: "https://example.test/docs",
        category: "database",
        order: 5,
        deprecated: {
          reason: messages.why,
          since: "1.2.0",
          replacedBy: "plugin.next",
        },
        stability: "beta",
        keywords: ["sql", messages.name],
        capabilities: { distributed: true },
      },
    });
    expect(dto).toEqual({
      id: "plugin.demo",
      label: "Demo",
      description: "plain",
      docsUrl: "https://example.test/docs",
      category: "database",
      order: 5,
      deprecated: {
        reason: "Use the new one",
        since: "1.2.0",
        replacedBy: "plugin.next",
      },
      stability: "beta",
      keywords: ["sql", "Demo"],
      capabilities: { distributed: true },
    });
    expect(registryMetaDtoSchema.safeParse(dto).success).toBe(true);
  });

  it("omits absent optional fields", () => {
    expect(toRegistryMetaDto({ definition: base })).toEqual({
      id: "demo",
      label: "Demo",
    });
  });
});

describe("compareRegistryEntries", () => {
  it("sorts by order, then label, then id", () => {
    const sorted = [
      { id: "c", label: "Zed" },
      { id: "b", label: "Alpha", order: 10 },
      { id: "a", label: "Beta", order: 10 },
      { id: "d", label: "Alpha", order: 10 },
      { id: "e", label: "Last", order: 2000 },
    ].toSorted(compareRegistryEntries);
    expect(sorted.map((entry) => entry.id)).toEqual(["b", "d", "a", "c", "e"]);
  });
});

describe("readCapability", () => {
  it("reads a declared flag and falls back when absent", () => {
    expect(
      readCapability({
        definition: { capabilities: { distributed: true } },
        key: "distributed",
        fallback: false,
      }),
    ).toBe(true);
    expect(
      readCapability({ definition: {}, key: "distributed", fallback: false }),
    ).toBe(false);
  });
});
