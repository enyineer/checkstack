import { describe, expect, it } from "bun:test";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";

import { WIDGET_LAYOUT_VERSION } from "./index";

const GENERATED_DIR = path.join(import.meta.dir, "..", "generated");
const SCHEMA_FILE = path.join(
  GENERATED_DIR,
  `widget-layout.v${WIDGET_LAYOUT_VERSION}.schema.json`,
);
const HASH_FILE = `${SCHEMA_FILE}.sha256`;

describe("generated widget layout schema", () => {
  it("is committed and matches its pinned sha256", () => {
    const schema = readFileSync(SCHEMA_FILE, "utf8");
    const hash = readFileSync(HASH_FILE, "utf8").trim();
    expect(createHash("sha256").update(schema, "utf8").digest("hex")).toBe(hash);
  });

  it("is a draft 2020-12 schema with the recursive node definition", () => {
    const schema = JSON.parse(readFileSync(SCHEMA_FILE, "utf8")) as {
      $schema?: string;
      $defs?: Record<string, unknown>;
      properties?: { version?: { const?: number } };
    };
    expect(schema.$schema).toContain("2020-12");
    expect(schema.$defs?.WidgetLayoutNode).toBeDefined();
    expect(schema.properties?.version?.const).toBe(WIDGET_LAYOUT_VERSION);
  });
});
