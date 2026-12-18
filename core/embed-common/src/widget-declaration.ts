import { z } from "zod";
import { qualifiedIdSchema } from "@checkstack/common";

import { widgetLayoutSchema } from "./layout";
import { WIDGET_DATA_LIMITS } from "./limits";

/**
 * The widget DECLARATION: what a plugin contributes to the embed platform.
 *
 * A plugin registers `{ id, surface, appliesTo, dataSource, layout }` against
 * the platform's widget extension point (`embed-backend`). `dataSource` names
 * the contract procedure that resolves the widget's data for a viewer and how
 * the host input maps onto it; `layout` is the data-free, versioned layout
 * vocabulary. The declaration itself is NEVER sent to the host unchanged: the
 * public DTO is {@link widgetDescriptorSchema}, which drops the internal
 * `dataSource` wiring.
 */

/** Which host surface a widget appears on. */
export const WIDGET_SURFACES = ["entity-section", "entity-card", "home"] as const;
export const widgetSurfaceSchema = z.enum(WIDGET_SURFACES);
export type WidgetSurface = z.infer<typeof widgetSurfaceSchema>;

/**
 * A catalog environment a widget resolves against. Backstage entities have no
 * environment concept, so the host sends one explicitly; the default is
 * `production` and a missing/unknown environment falls back to the worst one
 * (see the interface docs).
 */
export const widgetEnvironmentSchema = z
  .string()
  .min(1)
  .max(WIDGET_DATA_LIMITS.maxLabelLength)
  .default("production");
export type WidgetEnvironment = z.infer<typeof widgetEnvironmentSchema>;

/** Which entities a widget applies to (kinds and an optional ref pattern). */
export const widgetAppliesToSchema = z.object({
  entityKinds: z
    .array(z.string().min(1).max(64))
    .max(50)
    .optional()
    .describe("Host entity kinds the widget applies to, e.g. [\"component\"]."),
  entityRefPattern: z
    .string()
    .min(1)
    .max(200)
    .optional()
    .describe("An optional host entity-ref glob the widget applies to."),
});
export type WidgetAppliesTo = z.infer<typeof widgetAppliesToSchema>;

/** The contract procedure a widget's data comes from, and its input mapping. */
export const widgetDataSourceSchema = z.object({
  procedure: qualifiedIdSchema
    .max(128)
    .describe("Qualified contract procedure `<pluginId>.<procedure>`, e.g. \"healthcheck.getBulkSystemHealthStatus\". Provenance only; the registry verifies it belongs to the contributing plugin."),
  inputMapping: z
    .record(
      z.string().min(1).max(64),
      z.string().min(1).max(128),
    )
    .describe("Maps the widget input onto the procedure input, e.g. { systemIds: \"systemIds\" }."),
});
export type WidgetDataSource = z.infer<typeof widgetDataSourceSchema>;

/**
 * Whose systems a widget surfaces.
 *
 * - `viewer` (the default when absent): the systems the host entity links to
 *   (entity surfaces) or the viewer's "my systems" (home).
 * - `instance`: every system the viewer may read, optionally narrowed by the
 *   `filter` of `resolveWidgetData`. Always filtered to the caller's read
 *   access; never the whole instance for a viewer who may read only part of it.
 */
export const WIDGET_SCOPES = ["viewer", "instance"] as const;
export const widgetScopeSchema = z.enum(WIDGET_SCOPES);
export type WidgetScope = z.infer<typeof widgetScopeSchema>;

/** A widget a plugin contributes to the embed platform. */
export const widgetDeclarationSchema = z.object({
  id: z
    .string()
    .min(1)
    .max(WIDGET_DATA_LIMITS.maxIdLength)
    .describe("Widget id, qualified as `<pluginId>.<localId>`."),
  surface: widgetSurfaceSchema,
  title: z.string().min(1).max(WIDGET_DATA_LIMITS.maxLabelLength),
  description: z.string().min(1).max(WIDGET_DATA_LIMITS.maxTextLength).optional(),
  scope: widgetScopeSchema
    .optional()
    .describe("Whose systems the widget surfaces; absent means `viewer`."),
  appliesTo: widgetAppliesToSchema,
  dataSource: widgetDataSourceSchema
    .optional()
    .describe("Optional provenance of the widget's data. The resolver, not this field, reads the data."),
  layout: widgetLayoutSchema,
});
export type WidgetDeclaration = z.infer<typeof widgetDeclarationSchema>;

/**
 * The PUBLIC descriptor of a widget, returned by `embed.listWidgets`. Same as a
 * declaration but without the internal `dataSource` wiring, plus the environment
 * it was resolved for.
 */
export const widgetDescriptorSchema = widgetDeclarationSchema
  .omit({ dataSource: true })
  .extend({ environment: widgetEnvironmentSchema });
export type WidgetDescriptor = z.infer<typeof widgetDescriptorSchema>;
