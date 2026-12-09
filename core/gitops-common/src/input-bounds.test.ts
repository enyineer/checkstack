import { describe, expect, it } from "bun:test";
import { gitopsContract } from "./rpc-contract";

// Input-bound regression tests: oversized, empty and out-of-range inputs
// must be rejected at the contract, and a normal input must still parse.
type StandardSchema = { "~standard": { validate: (value: unknown) => unknown } };
type InputSchemaHolder = { "~orpc": { inputSchema?: StandardSchema } };
const procedures: Record<string, InputSchemaHolder> = gitopsContract;

function accepts({ key, input }: { key: string; input: unknown }): boolean {
  const schema = procedures[key]?.["~orpc"].inputSchema;
  if (!schema) throw new Error(`${key} has no input schema`);
  const result = schema["~standard"].validate(input) as { issues?: unknown };
  return !result.issues;
}

const long = (n: number) => "x".repeat(n);

describe("gitops-common input bounds", () => {
  it("listProvenance accepts a normal input", () => {
    expect(accepts({ key: "listProvenance", input: {} })).toBe(true);
  });
  it("listProvenance rejects out-of-bound inputs", () => {
    for (const input of [
      {"limit": 101},
      {"limit": 0},
      {"offset": -1},
      {"providerId": long(256)},
    ]) {
      expect(accepts({ key: "listProvenance", input })).toBe(false);
    }
  });
  it("createProvider accepts a normal input", () => {
    expect(accepts({ key: "createProvider", input: {"type": "github", "target": "o/r", "pathPattern": "**/*.yaml"} })).toBe(true);
  });
  it("createProvider rejects out-of-bound inputs", () => {
    for (const input of [
      {"type": "github", "target": long(501), "pathPattern": "a"},
      {"type": "github", "target": "o/r", "pathPattern": "a", "syncInterval": 30},
    ]) {
      expect(accepts({ key: "createProvider", input })).toBe(false);
    }
  });
});
