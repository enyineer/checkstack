import { describe, expect, it } from "bun:test";
import { cacheContract } from "./rpc-contract";

// Input-bound regression tests: oversized, empty and out-of-range inputs
// must be rejected at the contract, and a normal input must still parse.
type StandardSchema = { "~standard": { validate: (value: unknown) => unknown } };
type InputSchemaHolder = { "~orpc": { inputSchema?: StandardSchema } };
const procedures: Record<string, InputSchemaHolder> = cacheContract;

function accepts({ key, input }: { key: string; input: unknown }): boolean {
  const schema = procedures[key]?.["~orpc"].inputSchema;
  if (!schema) throw new Error(`${key} has no input schema`);
  const result = schema["~standard"].validate(input) as { issues?: unknown };
  return !result.issues;
}

const long = (n: number) => "x".repeat(n);

describe("cache-common input bounds", () => {
  it("listEntries accepts a normal input", () => {
    expect(accepts({ key: "listEntries", input: {"pluginId": "p"} })).toBe(true);
  });
  it("listEntries rejects out-of-bound inputs", () => {
    for (const input of [
      {"pluginId": "p", "limit": 201},
      {"pluginId": "p", "offset": 2000000},
    ]) {
      expect(accepts({ key: "listEntries", input })).toBe(false);
    }
  });
});
