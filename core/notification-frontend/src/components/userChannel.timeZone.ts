import { browserTimeZone } from "@checkstack/common";
import { z } from "zod";

const FieldsSchema = z.object({
  properties: z.record(
    z.string(),
    z.object({ "x-time-zone": z.boolean().optional() }),
  ),
});

/**
 * A channel's settings with every empty time zone field filled with the
 * browser's zone, so that saving the form saves it. It then shows as an
 * unsaved change until the person saves.
 */
export function withBrowserTimeZone({
  schema,
  config,
  zone = browserTimeZone(),
}: {
  schema: Record<string, unknown> | undefined;
  config: Record<string, unknown>;
  zone?: string;
}): Record<string, unknown> {
  const parsed = FieldsSchema.safeParse(schema);
  if (!parsed.success) return config;
  const filled = { ...config };
  for (const [key, field] of Object.entries(parsed.data.properties))
    if (field["x-time-zone"] && !filled[key]) filled[key] = zone;
  return filled;
}
