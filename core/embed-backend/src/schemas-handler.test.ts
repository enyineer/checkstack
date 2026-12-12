import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";

import {
  EMBED_SCHEMA_BASE_PATH,
  WIDGET_LAYOUT_SCHEMA_PATH,
} from "@checkstack/embed-common";

import { createEmbedSchemasHandler } from "./schemas-handler";

const handler = createEmbedSchemasHandler();

const GENERATED_FILE = path.join(
  import.meta.dir,
  "..",
  "..",
  "embed-common",
  "generated",
  "widget-layout.v1.schema.json",
);

describe("createEmbedSchemasHandler", () => {
  it("serves the widget layout schema at the frozen path", async () => {
    const res = await handler(
      new Request(`http://x${WIDGET_LAYOUT_SCHEMA_PATH}`),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("schema+json");
    expect(res.headers.get("access-control-allow-origin")).toBe("*");
    // The served bytes are exactly the committed, hash-pinned file.
    expect(await res.text()).toBe(readFileSync(GENERATED_FILE, "utf8"));
  });

  it("serves an index of the published schemas", async () => {
    const res = await handler(new Request(`http://x${EMBED_SCHEMA_BASE_PATH}/index.json`));
    expect(res.status).toBe(200);
    const body = (await res.json()) as { schemas: { path: string }[] };
    expect(body.schemas[0]?.path).toBe(WIDGET_LAYOUT_SCHEMA_PATH);
  });

  it("404s an unknown schema and 405s a non-GET", async () => {
    const notFound = await handler(
      new Request(`http://x${EMBED_SCHEMA_BASE_PATH}/nope.json`),
    );
    expect(notFound.status).toBe(404);
    const wrongMethod = await handler(
      new Request(`http://x${WIDGET_LAYOUT_SCHEMA_PATH}`, { method: "POST" }),
    );
    expect(wrongMethod.status).toBe(405);
  });
});
