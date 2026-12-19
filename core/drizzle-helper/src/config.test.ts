import { describe, it, expect } from "bun:test";
import { backendDrizzleConfig, resolveSchemaPath } from "./config";

const has =
  (...files: string[]) =>
  (candidate: string) =>
    files.includes(candidate);

describe("resolveSchemaPath", () => {
  it("reads src/schema.ts of a backend package", () => {
    expect(resolveSchemaPath({ exists: has("./src/schema.ts") })).toBe(
      "./src/schema.ts",
    );
  });

  it("reads src/backend/schema.ts of a single-package plugin", () => {
    expect(resolveSchemaPath({ exists: has("./src/backend/schema.ts") })).toBe(
      "./src/backend/schema.ts",
    );
  });

  it("is undefined when the package has no schema", () => {
    expect(resolveSchemaPath({ exists: has() })).toBeUndefined();
  });
});

describe("backendDrizzleConfig", () => {
  it("always writes migrations to the package's drizzle folder", () => {
    for (const schema of ["./src/schema.ts", "./src/backend/schema.ts"]) {
      const config = backendDrizzleConfig({ exists: has(schema) });
      expect(config.schema).toBe(schema);
      expect(config.out).toBe("./drizzle");
    }
  });
});
