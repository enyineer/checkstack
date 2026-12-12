import { z } from "zod";

import { widgetLayoutSchema } from "./layout";

/**
 * The canonical rendering of the widget layout JSON Schema.
 *
 * ONE implementation, used by the generator (`scripts/generate-embed-schema.ts`)
 * to write the committed, hash-pinned file AND by the backend's schema endpoint
 * (`/api/embed/v1/schemas/widget-layout.v1.json`) to serve the exact same
 * bytes, so a host that copies the file and a host that fetches the URL agree
 * on one contract (critique m8). Pure: no Node APIs, so it is safe to import
 * from a frontend bundle too.
 */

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
export function renderWidgetLayoutJsonSchema(): string {
  const json = z.toJSONSchema(widgetLayoutSchema, {
    io: "input",
    unrepresentable: "any",
    target: "draft-2020-12",
  });
  return `${JSON.stringify(sortKeys(json), null, 2)}\n`;
}
