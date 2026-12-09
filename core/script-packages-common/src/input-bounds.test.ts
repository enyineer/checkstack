import { describe, expect, it } from "bun:test";
import { scriptPackagesContract } from "./rpc-contract";

// Input-bound regression tests: oversized, empty and out-of-range inputs
// must be rejected at the contract, and a normal input must still parse.
type StandardSchema = { "~standard": { validate: (value: unknown) => unknown } };
type InputSchemaHolder = { "~orpc": { inputSchema?: StandardSchema } };
const procedures: Record<string, InputSchemaHolder> = scriptPackagesContract;

function accepts({ key, input }: { key: string; input: unknown }): boolean {
  const schema = procedures[key]?.["~orpc"].inputSchema;
  if (!schema) throw new Error(`${key} has no input schema`);
  const result = schema["~standard"].validate(input) as { issues?: unknown };
  return !result.issues;
}

const long = (n: number) => "x".repeat(n);

describe("script-packages-common input bounds", () => {
  it("addPackage accepts a normal input", () => {
    expect(accepts({ key: "addPackage", input: {"name": "lodash", "version": "4.17.21"} })).toBe(true);
  });
  it("addPackage rejects out-of-bound inputs", () => {
    for (const input of [
      {"name": "lodash", "version": "^4.17.21"},
      {"name": long(215), "version": "1.0.0"},
    ]) {
      expect(accepts({ key: "addPackage", input })).toBe(false);
    }
  });
});
