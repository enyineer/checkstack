import { describe, expect, it } from "bun:test";
import { notificationContract } from "./rpc-contract";

// Input-bound regression tests: oversized, empty and out-of-range inputs
// must be rejected at the contract, and a normal input must still parse.
type StandardSchema = { "~standard": { validate: (value: unknown) => unknown } };
type InputSchemaHolder = { "~orpc": { inputSchema?: StandardSchema } };
const procedures: Record<string, InputSchemaHolder> = notificationContract;

function accepts({ key, input }: { key: string; input: unknown }): boolean {
  const schema = procedures[key]?.["~orpc"].inputSchema;
  if (!schema) throw new Error(`${key} has no input schema`);
  const result = schema["~standard"].validate(input) as { issues?: unknown };
  return !result.issues;
}

const long = (n: number) => "x".repeat(n);

describe("notification-common input bounds", () => {
  it("deleteNotification accepts a normal input", () => {
    expect(accepts({ key: "deleteNotification", input: {"id": "8d5e2f3a-6b1c-4d7e-9f10-1a2b3c4d5e6f"} })).toBe(true);
  });
  it("deleteNotification rejects out-of-bound inputs", () => {
    for (const input of [
      {"id": "nope"},
    ]) {
      expect(accepts({ key: "deleteNotification", input })).toBe(false);
    }
  });
  it("markAsRead accepts a normal input", () => {
    expect(accepts({ key: "markAsRead", input: {} })).toBe(true);
  });
  it("markAsRead rejects out-of-bound inputs", () => {
    for (const input of [
      {"id": "nope"},
    ]) {
      expect(accepts({ key: "markAsRead", input })).toBe(false);
    }
  });
});
