import { describe, expect, it } from "bun:test";
import { authContract } from "./rpc-contract";

// Input-bound regression tests: oversized, empty and out-of-range inputs
// must be rejected at the contract, and a normal input must still parse.
type StandardSchema = { "~standard": { validate: (value: unknown) => unknown } };
type InputSchemaHolder = { "~orpc": { inputSchema?: StandardSchema } };
const procedures: Record<string, InputSchemaHolder> = authContract;

function accepts({ key, input }: { key: string; input: unknown }): boolean {
  const schema = procedures[key]?.["~orpc"].inputSchema;
  if (!schema) throw new Error(`${key} has no input schema`);
  const result = schema["~standard"].validate(input) as { issues?: unknown };
  return !result.issues;
}

const long = (n: number) => "x".repeat(n);

describe("auth-common input bounds", () => {
  it("deleteUser accepts a normal input", () => {
    expect(accepts({ key: "deleteUser", input: {"id": "u1"} })).toBe(true);
  });
  it("deleteUser rejects out-of-bound inputs", () => {
    for (const input of [
      {"id": ""},
      {"id": long(256)},
    ]) {
      expect(accepts({ key: "deleteUser", input })).toBe(false);
    }
  });
  it("getUsers accepts a normal input", () => {
    expect(accepts({ key: "getUsers", input: {"limit": 5} })).toBe(true);
  });
  it("getUsers rejects out-of-bound inputs", () => {
    for (const input of [
      {"limit": 501},
    ]) {
      expect(accepts({ key: "getUsers", input })).toBe(false);
    }
  });
  it("deleteTeam accepts a normal input", () => {
    expect(accepts({ key: "deleteTeam", input: {"id": "t1"} })).toBe(true);
  });
  it("deleteTeam rejects out-of-bound inputs", () => {
    for (const input of [
      {"id": ""},
      {"id": long(256)},
    ]) {
      expect(accepts({ key: "deleteTeam", input })).toBe(false);
    }
  });
});
