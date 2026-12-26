import { z } from "zod";

import { defineSettings, field } from "@checkstack/common";

import { embedAccess, embedResourceTypes } from "./access";
import { WIDGET_DATA_LIMITS } from "./limits";

/**
 * The per-surface admin toggles of the embed platform (plan v2, decision 6:
 * "admin toggles per surface"). One stored setting holds, for each host surface
 * (`entity-section`, `entity-card`, `home`), whether the surface shows widgets
 * at all and which widgets are turned off on it.
 *
 * The list is a DENY list (`disabledWidgetIds`): a widget a plugin contributes
 * LATER is on by default, so adding a widget never silently hides behind an
 * allow-list an admin saved before it existed. The stored value is a config row
 * in the plugin's scope (see `defineSettings`), read by every pod, so the
 * surface toggles are instance-wide and survive a restart.
 */

/** Whether a surface shows widgets, and which widgets are off on it. */
export const embedSurfaceToggleSchema = z.object({
  enabled: field
    .boolean({ label: "Show widgets" })
    .default(true)
    .describe("Turn this off to hide every widget here."),
  disabledWidgetIds: field
    .resource({
      type: embedResourceTypes.widget,
      action: "manage",
      label: "Widgets to hide",
      multiple: true,
    })
    .max(WIDGET_DATA_LIMITS.maxArrayItems * 5)
    .default([])
    .describe(
      "Widgets you turned off here. New widgets show up automatically.",
    ),
});
export type EmbedSurfaceToggle = z.infer<typeof embedSurfaceToggleSchema>;

/** The three surfaces' toggles. */
export const embedWidgetSurfaceSettingsSchema = z.object({
  entitySection: embedSurfaceToggleSchema
    .default({ enabled: true, disabledWidgetIds: [] })
    .meta({ title: "Backstage component tab" })
    .describe("Widgets on the Checkstack tab of a Backstage component."),
  entityCard: embedSurfaceToggleSchema
    .default({ enabled: true, disabledWidgetIds: [] })
    .meta({ title: "Backstage component card" })
    .describe("Widgets on the status card in the overview of a Backstage component."),
  home: embedSurfaceToggleSchema
    .default({ enabled: true, disabledWidgetIds: [] })
    .meta({ title: "Backstage home page" })
    .describe("Widgets on the Backstage home page."),
});
export type EmbedWidgetSurfaceSettings = z.infer<
  typeof embedWidgetSurfaceSettingsSchema
>;

/** The value in effect until an admin saves (every surface on, nothing off). */
export const EMBED_WIDGET_SURFACE_DEFAULTS: EmbedWidgetSurfaceSettings = {
  entitySection: { enabled: true, disabledWidgetIds: [] },
  entityCard: { enabled: true, disabledWidgetIds: [] },
  home: { enabled: true, disabledWidgetIds: [] },
};

/**
 * The stored per-surface toggles. `access: embedAccess.manage` gates both the
 * emitted read and write on the `embed.widget.manage` rule; the settings page
 * gates its section on the emitted update procedure (change-level), so
 * `bun run check:manage-capabilities` stays clean.
 */
export const embedWidgetSurfaceSettings = defineSettings({
  id: "widget-surfaces",
  version: 1,
  schema: embedWidgetSurfaceSettingsSchema,
  default: EMBED_WIDGET_SURFACE_DEFAULTS,
  access: embedAccess.manage,
  names: {
    get: "getSurfaces",
    update: "setSurfaces",
  },
  ai: {
    get: {
      title: "Get embed widget surfaces",
      description:
        "Get which host surfaces show embed widgets and which widgets are off on each.",
    },
    update: {
      title: "Update embed widget surfaces",
      description:
        "Turn embed widgets on or off per surface, or switch individual widgets off.",
    },
  },
});
