import { describe, expect, it } from "bun:test";
import { queueContract } from "./rpc-contract";

// Input-bound regression tests: oversized, empty and out-of-range inputs
// must be rejected at the contract, and a normal input must still parse.
type StandardSchema = { "~standard": { validate: (value: unknown) => unknown } };
type InputSchemaHolder = { "~orpc": { inputSchema?: StandardSchema } };
const procedures: Record<string, InputSchemaHolder> = queueContract;

function accepts({ key, input }: { key: string; input: unknown }): boolean {
  const schema = procedures[key]?.["~orpc"].inputSchema;
  if (!schema) throw new Error(`${key} has no input schema`);
  const result = schema["~standard"].validate(input) as { issues?: unknown };
  return !result.issues;
}

const long = (n: number) => "x".repeat(n);

describe("queue-common input bounds", () => {
  it("listJobs accepts a normal input", () => {
    expect(accepts({ key: "listJobs", input: {"pluginId": "p", "state": "waiting"} })).toBe(true);
  });
  it("listJobs rejects out-of-bound inputs", () => {
    for (const input of [
      {"pluginId": "p", "state": "waiting", "limit": 201},
    ]) {
      expect(accepts({ key: "listJobs", input })).toBe(false);
    }
  });
});
