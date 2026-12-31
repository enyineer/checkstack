import { defineResource } from "@checkstack/common";

import { pluginMetadata } from "./plugin-metadata";

/**
 * The embed plugin's team-scopable resource.
 *
 * The noun is `"widget"`, so the stored rule ids are `embed.widget.read` /
 * `embed.widget.manage` and team grants are keyed on `embed.widget`. The rules
 * gate the embed SURFACE (who may use the widget read procedures at all); the
 * per-system data is filtered in the handler against each viewer's catalog
 * access, because a host entity ref is not a Checkstack system id and no
 * declarative `instanceAccess` mode can name the resolved system.
 */
export const embedResource = defineResource({
  plugin: pluginMetadata,
  id: "widget",
  label: "Widget",
  labelPlural: "Widgets",
  levels: {
    read: { description: "Read embed widgets and their resolved data" },
    manage: {
      description: "Configure which widgets each host surface shows",
    },
  },
});

/** Rules by level, for `proc({ access: [...] })`. */
export const embedAccess = embedResource.rules;

/** Resource types by name, for capability call sites. */
export const embedResourceTypes = {
  widget: embedResource.type,
};
