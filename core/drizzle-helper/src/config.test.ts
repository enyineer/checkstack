import { describe, it, expect } from "bun:test";
import { drizzleKitArgs, planGenerate, resolveSchemaPath } from "./config";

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

describe("planGenerate", () => {
  const plan = ({ type, files = [] }: { type?: string; files?: string[] }) =>
    planGenerate({
      exists: has(...files),
      readPackageJson: () => {
        if (type === undefined) throw new Error("ENOENT");
        return JSON.stringify({ checkstack: { type } });
      },
    });

  it("generates when there is a schema", () => {
    expect(plan({ type: "plugin", files: ["./src/backend/schema.ts"] })).toEqual({
      kind: "generate",
      schemaPath: "./src/backend/schema.ts",
    });
  });

  it("has nothing to do for a backend without tables (most plugin families)", () => {
    expect(plan({ type: "backend" })).toEqual({
      kind: "noTables",
      schemaPath: "./src/schema.ts",
    });
    expect(plan({ type: "plugin" }).kind).toBe("noTables");
  });

  it("fails anywhere else instead of silently doing nothing", () => {
    expect(plan({ type: "frontend" }).kind).toBe("notABackend");
    expect(plan({}).kind).toBe("notABackend");
  });
});

describe("drizzleKitArgs", () => {
  it("writes to the package's drizzle folder and needs no config file", () => {
    const args = drizzleKitArgs({ schemaPath: "./src/schema.ts" });
    expect(args.join(" ")).toBe(
      "generate --dialect postgresql --schema ./src/schema.ts --out ./drizzle",
    );
  });
});
