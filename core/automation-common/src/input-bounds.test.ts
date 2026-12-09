import { describe, expect, it } from "bun:test";
import { automationContract } from "./rpc-contract";

// Input-bound regression tests: oversized, empty and out-of-range inputs
// must be rejected at the contract, and a normal input must still parse.
type StandardSchema = { "~standard": { validate: (value: unknown) => unknown } };
type InputSchemaHolder = { "~orpc": { inputSchema?: StandardSchema } };
const procedures: Record<string, InputSchemaHolder> = automationContract;

function accepts({ key, input }: { key: string; input: unknown }): boolean {
  const schema = procedures[key]?.["~orpc"].inputSchema;
  if (!schema) throw new Error(`${key} has no input schema`);
  const result = schema["~standard"].validate(input) as { issues?: unknown };
  return !result.issues;
}

const long = (n: number) => "x".repeat(n);

describe("automation-common input bounds", () => {
  it("getAutomation accepts a normal input", () => {
    expect(accepts({ key: "getAutomation", input: {"id": "a1"} })).toBe(true);
  });
  it("getAutomation rejects out-of-bound inputs", () => {
    for (const input of [
      {"id": ""},
      {"id": long(256)},
    ]) {
      expect(accepts({ key: "getAutomation", input })).toBe(false);
    }
  });
});
