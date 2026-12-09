import { describe, expect, it } from "bun:test";
import { integrationContract } from "./rpc-contract";

// Input-bound regression tests: oversized, empty and out-of-range inputs
// must be rejected at the contract, and a normal input must still parse.
type StandardSchema = { "~standard": { validate: (value: unknown) => unknown } };
type InputSchemaHolder = { "~orpc": { inputSchema?: StandardSchema } };
const procedures: Record<string, InputSchemaHolder> = integrationContract;

function accepts({ key, input }: { key: string; input: unknown }): boolean {
  const schema = procedures[key]?.["~orpc"].inputSchema;
  if (!schema) throw new Error(`${key} has no input schema`);
  const result = schema["~standard"].validate(input) as { issues?: unknown };
  return !result.issues;
}

const long = (n: number) => "x".repeat(n);

describe("integration-common input bounds", () => {
  it("getConnection accepts a normal input", () => {
    expect(accepts({ key: "getConnection", input: {"id": "c1"} })).toBe(true);
  });
  it("getConnection rejects out-of-bound inputs", () => {
    for (const input of [
      {"id": ""},
      {"id": long(256)},
    ]) {
      expect(accepts({ key: "getConnection", input })).toBe(false);
    }
  });
});
