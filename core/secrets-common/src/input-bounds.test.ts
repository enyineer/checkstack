import { describe, expect, it } from "bun:test";
import { secretsContract } from "./rpc-contract";

// Input-bound regression tests: oversized, empty and out-of-range inputs
// must be rejected at the contract, and a normal input must still parse.
type StandardSchema = { "~standard": { validate: (value: unknown) => unknown } };
type InputSchemaHolder = { "~orpc": { inputSchema?: StandardSchema } };
const procedures: Record<string, InputSchemaHolder> = secretsContract;

function accepts({ key, input }: { key: string; input: unknown }): boolean {
  const schema = procedures[key]?.["~orpc"].inputSchema;
  if (!schema) throw new Error(`${key} has no input schema`);
  const result = schema["~standard"].validate(input) as { issues?: unknown };
  return !result.issues;
}

const long = (n: number) => "x".repeat(n);

describe("secrets-common input bounds", () => {
  it("setSecret accepts a normal input", () => {
    expect(accepts({ key: "setSecret", input: {"name": "MY_SECRET", "value": "v"} })).toBe(true);
  });
  it("setSecret rejects out-of-bound inputs", () => {
    for (const input of [
      {"name": "MY_SECRET", "value": ""},
      {"name": "MY_SECRET", "value": long(65537)},
    ]) {
      expect(accepts({ key: "setSecret", input })).toBe(false);
    }
  });
});
