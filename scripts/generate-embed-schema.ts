#!/usr/bin/env bun
/**
 * Generates the published JSON Schema of the embed widget layout vocabulary,
 * plus its sha256, into `core/embed-common/generated/`.
 *
 * The host (Backstage) copies the schema bytes and pins them by the committed
 * sha256, so the two repos agree on ONE contract (critique m8). The schema is
 * served at a stable versioned endpoint (`WIDGET_LAYOUT_SCHEMA_PATH`).
 *
 * Emits (committed):
 *   core/embed-common/generated/widget-layout.v<N>.schema.json
 *   core/embed-common/generated/widget-layout.v<N>.schema.json.sha256
 *
 * Modes:
 *   - default: write the files to disk.
 *   - --check: regenerate in memory and diff against the committed files; exit
 *     1 on drift. Run in CI, mirroring `generate:sdk:check`.
 */

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import {
  WIDGET_LAYOUT_VERSION,
  widgetLayoutSchema,
} from "../core/embed-common/src/index.ts";

const ROOT = process.cwd();
const GENERATED_DIR = path.join(ROOT, "core", "embed-common", "generated");
export const EMBED_WIDGET_LAYOUT_SCHEMA_FILE = path.join(
  GENERATED_DIR,
  `widget-layout.v${WIDGET_LAYOUT_VERSION}.schema.json`,
);
export const EMBED_WIDGET_LAYOUT_HASH_FILE = `${EMBED_WIDGET_LAYOUT_SCHEMA_FILE}.sha256`;

const CHECK_ONLY = process.argv.includes("--check");

/** Recursively sort object keys, so the emitted bytes are deterministic. */
function sortKeys(node: unknown): unknown {
  if (Array.isArray(node)) return node.map((child) => sortKeys(child));
  if (typeof node !== "object" || node === null) return node;
  const record = node as Record<string, unknown>;
  return Object.fromEntries(
    Object.keys(record)
      .toSorted()
      .map((key) => [key, sortKeys(record[key])]),
  );
}

/** Render the widget layout JSON Schema, deterministically, as pretty JSON. */
export function renderEmbedWidgetLayoutSchema(): string {
  const json = z.toJSONSchema(widgetLayoutSchema, {
    io: "input",
    unrepresentable: "any",
    target: "draft-2020-12",
  });
  return `${JSON.stringify(sortKeys(json), null, 2)}\n`;
}

/** The sha256 of the rendered schema bytes (the pinned cross-repo hash). */
export function embedWidgetLayoutSchemaHash(): string {
  return createHash("sha256")
    .update(renderEmbedWidgetLayoutSchema(), "utf8")
    .digest("hex");
}

function main(): void {
  const schema = renderEmbedWidgetLayoutSchema();
  const hash = `${embedWidgetLayoutSchemaHash()}\n`;

  if (CHECK_ONLY) {
    const drifted: string[] = [];
    for (const [file, expected] of [
      [EMBED_WIDGET_LAYOUT_SCHEMA_FILE, schema],
      [EMBED_WIDGET_LAYOUT_HASH_FILE, hash],
    ] as const) {
      const actual = existsSync(file) ? readFileSync(file, "utf8") : undefined;
      if (actual !== expected) drifted.push(path.relative(ROOT, file));
    }
    if (drifted.length > 0) {
      console.error("The embed widget layout schema is out of sync with the sources:");
      for (const entry of drifted) console.error(`   - ${entry}`);
      console.error(
        "\nRun `bun run generate:embed-schema` and commit the change.",
      );
      process.exit(1);
    }
    console.log("Embed widget layout schema is up to date.");
    return;
  }

  mkdirSync(GENERATED_DIR, { recursive: true });
  writeFileSync(EMBED_WIDGET_LAYOUT_SCHEMA_FILE, schema, "utf8");
  writeFileSync(EMBED_WIDGET_LAYOUT_HASH_FILE, hash, "utf8");
  console.log(
    `Embed widget layout schema: v${WIDGET_LAYOUT_VERSION}, sha256 ${embedWidgetLayoutSchemaHash()} (${path.relative(ROOT, EMBED_WIDGET_LAYOUT_SCHEMA_FILE)}).`,
  );
}

if (import.meta.main) {
  main();
}
