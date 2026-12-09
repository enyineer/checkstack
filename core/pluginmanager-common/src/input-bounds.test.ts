import { describe, expect, it } from "bun:test";
import { pluginManagerContract } from "./rpc-contract";

// Input-bound regression tests: oversized, empty and out-of-range inputs
// must be rejected at the contract, and a normal input must still parse.
type StandardSchema = { "~standard": { validate: (value: unknown) => unknown } };
type InputSchemaHolder = { "~orpc": { inputSchema?: StandardSchema } };
const procedures: Record<string, InputSchemaHolder> = pluginManagerContract;

function accepts({ key, input }: { key: string; input: unknown }): boolean {
  const schema = procedures[key]?.["~orpc"].inputSchema;
  if (!schema) throw new Error(`${key} has no input schema`);
  const result = schema["~standard"].validate(input) as { issues?: unknown };
  return !result.issues;
}

const long = (n: number) => "x".repeat(n);

describe("pluginmanager-common input bounds", () => {
  it("previewUninstall accepts a normal input", () => {
    expect(accepts({ key: "previewUninstall", input: {"pluginName": "@scope/x"} })).toBe(true);
  });
  it("previewUninstall rejects out-of-bound inputs", () => {
    for (const input of [
      {"pluginName": ""},
      {"pluginName": long(215)},
    ]) {
      expect(accepts({ key: "previewUninstall", input })).toBe(false);
    }
  });
});
