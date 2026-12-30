import { createClientDefinition, proc } from "@checkstack/common";
import { z } from "zod";

import { embedAccess } from "./access";
import { WIDGET_DATA_LIMITS } from "./limits";
import { pluginMetadata } from "./plugin-metadata";
import { widgetDataEnvelopeSchema } from "./widget-dto";
import { embedWidgetSurfaceSettings } from "./widget-surface-settings";
import {
  widgetDescriptorSchema,
  widgetEnvironmentSchema,
  widgetSurfaceSchema,
} from "./widget-declaration";

/**
 * The frozen embed read contract (P1-freeze).
 *
 * Three procedures, all resolved AS the viewer:
 *
 * - `listWidgets` - the widgets a surface shows for an entity (layout as data);
 * - `resolveWidgetData` - one widget's bounded DTO for the viewer;
 * - `resolveEntityLinks` - the Checkstack systems a host entity is linked to,
 *   with provenance (annotation / imported / suggestion).
 *
 * The per-system gating is handler-enforced against each viewer's catalog
 * access (a host entity ref is not a Checkstack system id, so no declarative
 * `instanceAccess` mode can name the resolved system); see
 * `widget-access.ts` and the interface docs.
 */

/** A host entity reference, e.g. a Backstage ref (`component:default/payments-api`). */
const entityRefSchema = z
  .string()
  .min(1)
  .max(WIDGET_DATA_LIMITS.maxPathLength)
  .describe("Host entity reference, e.g. a Backstage ref `component:default/payments-api`.");

/**
 * The optional narrowing of an instance-scope widget (`scope: "instance"`).
 * Ignored by viewer-scope widgets. It can only narrow what the caller may
 * already read, never widen it.
 */
export const widgetFilterSchema = z.object({
  groupId: z
    .string()
    .min(1)
    .max(WIDGET_DATA_LIMITS.maxIdLength)
    .optional()
    .describe("Only the systems in this catalog group."),
  mineOnly: z
    .boolean()
    .optional()
    .describe("Only the viewer's own systems (their teams' and the ones they follow)."),
});
export type WidgetFilter = z.infer<typeof widgetFilterSchema>;

/** How a component-to-system link was established. */
export const ENTITY_LINK_PROVENANCE = ["annotation", "imported", "suggestion"] as const;
export const entityLinkProvenanceSchema = z.enum(ENTITY_LINK_PROVENANCE);
export type EntityLinkProvenance = z.infer<typeof entityLinkProvenanceSchema>;

/** One resolved component-to-system link, with provenance. */
export const entityLinkSchema = z.object({
  entityRef: entityRefSchema,
  systemId: z.string().min(1).max(WIDGET_DATA_LIMITS.maxIdLength),
  systemName: z.string().min(1).max(WIDGET_DATA_LIMITS.maxLabelLength),
  provenance: entityLinkProvenanceSchema,
  verified: z
    .boolean()
    .describe("True when a Checkstack system manager confirmed the link; suggestions are never applied."),
  environment: widgetEnvironmentSchema,
  /**
   * The link's readable source, e.g. "catalog-info.yaml in acme/payments". The
   * host shows this next to the provenance ("Linked to Payments by annotation in
   * catalog-info.yaml in acme/payments"), never a raw `url:` location. Absent for
   * a suggestion (it has no source).
   */
  source: z
    .string()
    .min(1)
    .max(WIDGET_DATA_LIMITS.maxTextLength)
    .optional()
    .describe("Readable source of an annotation link, e.g. \"catalog-info.yaml in acme/payments\"."),
  /** A browsable URL for the source, when the location is a URL. */
  sourceUrl: z
    .string()
    .min(1)
    .max(WIDGET_DATA_LIMITS.maxUrlLength)
    .optional()
    .describe("Browsable URL of the link's source, when it is a URL."),
});
export type EntityLink = z.infer<typeof entityLinkSchema>;

export const embedContract = {
  /** List the widgets a surface shows for an entity, newest layout version. */
  listWidgets: proc({
    userType: "public",
    access: [embedAccess.read],
    // A no-instance surface gate: any holder of the global rule or a team grant
    // of the embed widget type may list widgets. Which systems each widget then
    // surfaces is filtered per viewer in the handler.
    instanceAccess: { by: "type" },
    docs: {
      summary: "List the widgets a host page shows for a component.",
    },
    ai: {
      label: "List embed widgets",
      effect: "read",
      description:
        "List the widgets a host surface (entity section, entity card, home) shows for an entity, each with its layout and the environment it resolves against. Then read one widget's data with the resolveWidgetData procedure.",
    },
  })
    .input(
      z.object({
        surface: widgetSurfaceSchema,
        entityRef: entityRefSchema.optional(),
        environment: widgetEnvironmentSchema,
      }),
    )
    .output(z.array(widgetDescriptorSchema).max(WIDGET_DATA_LIMITS.maxArrayItems)),

  /** Resolve one widget's bounded DTO for the viewer. */
  resolveWidgetData: proc({
    userType: "authenticated",
    // Handler-enforced: the entity ref is resolved to catalog systems inside the
    // handler, then filtered against the viewer's readable systems
    // (`decideWidgetDataAccess`). No declarative mode can name the system.
    access: [],
    accessNote: {
      summary:
        "Resolved AS the viewer: the host entity ref is resolved to the Checkstack systems it links to, and the widget's data is returned only for the systems the viewer may read (the intersection, with the rest counted as hidden). A viewer who may read none of them is denied, never shown an empty widget. An instance-scope widget (`scope: \"instance\"`) covers every system the viewer may read, narrowed by the optional `filter` (a group, or only their own systems), capped at `INSTANCE_SYSTEM_CAP` systems; a viewer who may read no system at all is denied, a filter that matches nothing is an honest empty result. A viewer-scoped widget (its data belongs to no system, such as the viewer's dashboards) needs no system: any signed-in user or application gets what it may read. Pinned per principal kind by `decideWidgetDataAccess` / `decideInstanceWidgetAccess` / `decideViewerWidgetAccess` + `widget-access.test.ts`.",
    },
    docs: {
      summary: "Resolve one widget's data for the signed-in viewer.",
    },
    ai: {
      label: "Resolve embed widget data",
      effect: "read",
      description:
        "Resolve one widget's data for the signed-in viewer: the bounded payload plus a freshness timestamp and an openUrl deep link. Data is filtered to the systems the viewer may read. Get the widget id from the surface's widget list.",
    },
  })
    .input(
      z.object({
        widgetId: z
          .string()
          .min(1)
          .max(WIDGET_DATA_LIMITS.maxIdLength)
          .describe("Widget id, from the surface's widget list."),
        entityRef: entityRefSchema,
        environment: widgetEnvironmentSchema,
        filter: widgetFilterSchema
          .optional()
          .describe("Narrows an instance-scope widget (a group, or only the viewer's own systems)."),
      }),
    )
    .output(widgetDataEnvelopeSchema),

  /** Resolve the Checkstack systems a set of host entities is linked to. */
  resolveEntityLinks: proc({
    userType: "public",
    access: [embedAccess.read],
    // A list over the caller's readable systems: the handler resolves the
    // caller's read scope first, so suggestions are scoped BEFORE the cap and a
    // caller only ever sees systems they can read (v5: "suggestions only show
    // systems you can read").
    instanceAccess: { by: "listFilter" },
    docs: {
      summary: "Resolve the Checkstack systems a set of host entities is linked to.",
    },
    ai: {
      label: "Find the systems linked to a component",
      effect: "read",
      description:
        "Resolve the Checkstack systems one or more host entities are linked to, each with its provenance (linked by annotation, imported, or a suggestion). Suggestions are never applied automatically and are scoped to what the caller may read.",
    },
  })
    .input(
      z.object({
        entityRefs: z
          .array(entityRefSchema)
          .min(1)
          .max(WIDGET_DATA_LIMITS.maxArrayItems),
        environment: widgetEnvironmentSchema,
      }),
    )
    .output(z.array(entityLinkSchema).max(WIDGET_DATA_LIMITS.maxArrayItems)),

  // ── Admin: the per-surface widget toggles (plan v2, decision 6) ──────────────
  //
  // ADDITIVE to the frozen interface: the three READ procedures above and the
  // widget layout schema are unchanged; these Checkstack-internal admin
  // procedures are what the Embeds settings page calls. `get`/`set` are the
  // procedures `embedWidgetSurfaceSettings` emits (access: embed.widget.manage).

  ...embedWidgetSurfaceSettings.procedures,

  /** List every widget registered on this instance, for the surface toggles. */
  listWidgetTypes: proc({
    userType: "user",
    access: [embedAccess.manage],
    // A no-instance catalog endpoint a team-scoped widget manager may reach.
    instanceAccess: { by: "type" },
    docs: {
      summary: "List every embed widget registered on this instance.",
    },
    ai: {
      label: "List embed widget types",
      effect: "read",
      description: "List every embed widget registered on this instance.",
    },
  }).output(
    z
      .array(
        z.object({
          id: z.string().min(1).max(WIDGET_DATA_LIMITS.maxIdLength),
          surface: widgetSurfaceSchema,
          title: z.string().min(1).max(WIDGET_DATA_LIMITS.maxLabelLength),
          ownerPluginId: z.string().min(1).max(64),
        }),
      )
      .max(WIDGET_DATA_LIMITS.maxArrayItems),
  ),
};

/** Client definition for type-safe `usePluginClient` / `forPlugin` usage. */
export const EmbedApi = createClientDefinition({ plugin: pluginMetadata, contract: embedContract });
