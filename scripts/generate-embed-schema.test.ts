import { describe, expect, it } from "bun:test";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";

import {
  EMBED_WIDGET_LAYOUT_HASH_FILE,
  EMBED_WIDGET_LAYOUT_SCHEMA_FILE,
  embedWidgetLayoutSchemaHash,
  renderEmbedWidgetLayoutSchema,
} from "./generate-embed-schema";

describe("generate-embed-schema", () => {
  it("renders the schema deterministically", () => {
    expect(renderEmbedWidgetLayoutSchema()).toBe(renderEmbedWidgetLayoutSchema());
  });

  it("pins the committed sha256 to the committed schema bytes", () => {
    const schema = readFileSync(EMBED_WIDGET_LAYOUT_SCHEMA_FILE, "utf8");
    const committedHash = readFileSync(EMBED_WIDGET_LAYOUT_HASH_FILE, "utf8").trim();
    expect(createHash("sha256").update(schema, "utf8").digest("hex")).toBe(committedHash);
    expect(embedWidgetLayoutSchemaHash()).toBe(committedHash);
  });

  it("writes the schema where the package reads it", () => {
    expect(path.basename(EMBED_WIDGET_LAYOUT_SCHEMA_FILE)).toBe(
      "widget-layout.v1.schema.json",
    );
  });
});
