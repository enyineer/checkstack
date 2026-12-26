import { pluginMetadata } from "./plugin-metadata";
import { z } from "zod";
import { defineConfigRegistry } from "@checkstack/common";

/**
 * The status-page widget config registry. Page layouts store each block's
 * config opaquely (`{ type, config }`); the layout schema marks `config` with
 * `registryConfig` on this registry, and status-page-backend contributes the
 * validator, so the AI dry run of `updateStatusPage` checks every block config
 * against its widget's schema.
 */
export const statusWidgetConfigRegistry = defineConfigRegistry({
  plugin: pluginMetadata,
  id: "widget-types",
  label: "Status page widget",
});

/** JSON Schema key (on a widget's config object) listing its editor parts. */
export const WIDGET_EDITOR_PARTS_KEY = "x-statuspage-editor-parts";

declare const widgetEditorPartBrand: unique symbol;

/**
 * A bespoke editor for a GROUP of top-level config keys of a widget, for the
 * rare widget whose keys must be edited together (the event-feed scope tree
 * edits `systemIds`, `groupIds`, `excludedSystemIds` and `systemLabels` as one
 * control). Everything else in a widget config is a plain field the shared
 * form renders.
 *
 * Declared once in the `*-common` package that owns the keys' schema; the
 * owner's frontend contributes the renderer through
 * `StatusWidgetEditorPartSlot`. The builder renders the part for its keys and
 * the shared form for the rest. Without a loaded renderer the keys fall back
 * to the shared form, so the widget stays editable.
 */
export interface WidgetEditorPart<T extends Record<string, unknown> = Record<string, unknown>> {
  readonly id: string & { readonly [widgetEditorPartBrand]: true };
  /** The config keys the part edits (the keys of its schema). */
  readonly keys: readonly string[];
  /** The part's slice of the config. */
  readonly schema: z.ZodType<T>;
}

/** The value type of a widget editor part. */
export type WidgetEditorPartValue<P> = P extends WidgetEditorPart<infer T> ? T : never;

/**
 * Define a widget editor part over a slice (`schema.pick(...)`) of a widget
 * config schema. Ids are `<pluginId>.<name>`.
 */
export function defineWidgetEditorPart<S extends z.ZodRawShape>({
  id,
  schema,
}: {
  id: string;
  schema: z.ZodObject<S>;
}): WidgetEditorPart<z.infer<z.ZodObject<S>>> {
  return {
    id: id as WidgetEditorPart["id"],
    keys: Object.keys(schema.shape),
    schema: schema as unknown as z.ZodType<z.infer<z.ZodObject<S>>>,
  };
}

/**
 * Attach editor parts to a widget config schema. The part ids reach the
 * builder (and agents) through the served JSON Schema; parsing is unchanged.
 * Every part's keys must be keys of the schema.
 *
 * @public A widget attaches its own editor parts to its config schema with it.
 */
export function withWidgetEditorParts<T extends z.ZodObject>(
  schema: T,
  parts: readonly WidgetEditorPart[],
): T {
  const keys = new Set(Object.keys(schema.shape));
  for (const part of parts) {
    const missing = part.keys.filter((key) => !keys.has(key));
    if (missing.length > 0) {
      throw new Error(
        `withWidgetEditorParts: part "${part.id}" edits ${missing.join(", ")}, which the widget config does not have.`,
      );
    }
  }
  return schema.meta({ [WIDGET_EDITOR_PARTS_KEY]: parts.map((part) => part.id) }) as T;
}

/** The editor part ids a served widget config JSON Schema declares. */
export function widgetEditorPartIdsOf(
  jsonSchema: Readonly<Record<string, unknown>>,
): string[] {
  const ids = jsonSchema[WIDGET_EDITOR_PARTS_KEY];
  return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === "string") : [];
}

/**
 * The config a new block of a widget starts with: `schema.parse({})`, or, when
 * the schema has required fields without a default (an uptime widget needs a
 * system), the defaults of every field that has one. Never written twice: the
 * builder and agents both read it from `listWidgetTypes`.
 */
export function widgetConfigDefaults(schema: z.ZodType): Record<string, unknown> {
  const whole = schema.safeParse({});
  if (whole.success) return isRecord(whole.data) ? whole.data : {};
  if (schema instanceof z.ZodObject) {
    const partial = schema.partial().safeParse({});
    if (partial.success && isRecord(partial.data)) {
      return Object.fromEntries(
        Object.entries(partial.data).filter(([, value]) => value !== undefined),
      );
    }
  }
  return {};
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
