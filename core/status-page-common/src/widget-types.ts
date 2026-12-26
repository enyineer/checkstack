import { z } from "zod";
import { SubscriptionCategoryDescriptorSchema } from "./subscription-categories";
import {
  field,
  foreignResourceType,
  type StatusKind,
} from "@checkstack/common";
import {
  defineWidgetEditorPart,
  withWidgetEditorParts,
} from "./widget-editor-parts";
import { WidgetResourceFieldSchema } from "./widget-examples";

/**
 * An http(s) URL. Status pages render these as `<a href>` / `<img src>` on a
 * public surface, so disallow `javascript:` / `data:` / `file:` schemes that
 * `z.string().url()` would otherwise accept (operator-side stored-XSS guard).
 */
export const HttpUrlSchema = z
  .string()
  .max(2000)
  .url()
  .refine((v) => /^https?:\/\//i.test(v), {
    message: "Must be an http(s) URL",
  });

/**
 * Built-in widget catalog for status pages. Each widget has:
 *  - a CONFIG schema (what an operator edits + what is stored in the layout), and
 *  - a public DTO schema (the field-ALLOW-LISTED shape the public resolver emits).
 *
 * The DTO is the security boundary: a resolver MUST only ever emit DTO fields,
 * never the source resource's internal config / ids / `createdBy`. New plugins
 * contribute additional widget types via the backend widget-type registry; these
 * are the built-ins shipped by the platform.
 */

/**
 * Industry-standard public status vocabulary (Statuspage/Instatus/Cachet). The
 * INTERNAL health enum (healthy/degraded/unhealthy) is mapped onto this; the
 * public page never exposes the internal enum.
 */
export const PublicStatusSchema = z.enum([
  "operational",
  "degraded",
  "partial_outage",
  "major_outage",
  "maintenance",
  "unknown",
]);
export type PublicStatus = z.infer<typeof PublicStatusSchema>;

/**
 * The app's status vocabulary (`StatusKind`) on the public one. THE mapping
 * every status-page contributor uses, so a system reads the same on the public
 * page as in the app: `down` is a major outage, `degraded` degraded, and
 * `nodata` / `paused` (nothing a visitor can act on) read `unknown`, which the
 * overall banner ignores unless nothing else is known.
 */
const STATUS_KIND_PUBLIC: Readonly<Record<StatusKind, PublicStatus>> = {
  up: "operational",
  degraded: "degraded",
  down: "major_outage",
  maintenance: "maintenance",
  nodata: "unknown",
  paused: "unknown",
};

export function statusKindToPublic({ kind }: { kind: StatusKind }): PublicStatus {
  return STATUS_KIND_PUBLIC[kind];
}

// ===========================================================================
// Config schemas (stored in the layout; admin-edited)
//
// Every widget's config is ONE zod schema with `field.*` hints: the builder
// renders it with the shared field system, `listWidgetTypes` serves it to
// agents as JSON Schema, the AI dry run and `updateStatusPage` validate a
// layout against it, and the builder's defaults are `widgetConfigDefaults`.
// The domain widgets (system health, uptime, incidents, maintenance, ...)
// declare theirs in their OWNING plugin's `*-common`; the platform keeps only
// the content widgets and the generic event-feed pieces below.
// ===========================================================================

const CATALOG_SYSTEM = foreignResourceType({ qualified: "catalog.system" });
const CATALOG_GROUP = foreignResourceType({ qualified: "catalog.group" });

/**
 * Shared display options of the event-feed widgets (incidents, maintenance):
 * whether to show the update timeline and how many updates, and whether to
 * include recently resolved / completed items within a max age.
 *
 * @public A widget that lists events extends its config with it.
 */
export const EventFeedConfigSchema = z.object({
  /** Render the per-item update timeline. */
  showUpdates: field
    .boolean({ label: "Show updates", order: 10 })
    .default(true),
  /** Cap the latest updates shown per item. */
  maxUpdates: field
    .number({
      label: "Max updates per item",
      unit: "updates",
      integer: true,
      min: 1,
      max: 10,
      order: 11,
      hiddenWhen: { showUpdates: ["false"] },
    })
    .default(3),
  /** Include resolved incidents / completed maintenances (not just active). */
  includePast: field
    .boolean({ label: "Show recently resolved or completed", order: 12 })
    .default(false),
  /** Only past items resolved/completed within the last N days (stored in days). */
  pastMaxAgeDays: field
    .duration({
      label: "Max age",
      description: "Only resolved or completed items younger than this are shown.",
      storedAs: "d",
      presets: ["1d", "3d", "7d", "14d", "30d", "90d"],
      min: "1d",
      max: "90d",
      integer: true,
      order: 13,
      hiddenWhen: { includePast: ["false"] },
    })
    .default(7),
});

/**
 * Shared scope config for the event-feed widgets. The resolved scope is
 * `(systemIds ∪ members(groupIds)) − excludedSystemIds`, computed at RESOLVE
 * TIME so a member added to a group later is reflected automatically. An empty
 * resolved scope fails CLOSED (shows nothing) - it never falls back to "all".
 */
export const EventFeedScopeSchema = z.object({
  /** Explicitly-selected systems. */
  systemIds: field
    .resource({
      type: CATALOG_SYSTEM,
      action: "manage",
      multiple: true,
      label: "Systems",
      description: "Systems shown on their own, without their group.",
    })
    .default([]),
  /** Catalog groups whose (current) members are included. */
  groupIds: field
    .resource({
      type: CATALOG_GROUP,
      action: "read",
      multiple: true,
      label: "Groups",
      description: "Groups whose current members are shown (members added later are included too).",
    })
    .default([]),
  /** Systems removed from the resolved scope (e.g. one member of a group). */
  excludedSystemIds: field
    .resource({
      type: CATALOG_SYSTEM,
      action: "read",
      multiple: true,
      label: "Excluded systems",
      description: "Members of a selected group that are left out.",
    })
    .default([]),
  /**
   * Optional PUBLIC label override per system id (same mechanism as the system-
   * health widget's per-system `label`). The raw catalog name can leak internal
   * naming (e.g. `pay-svc-prod-3.internal`); an override lets operators present a
   * clean public label. Applied when the widget - and therefore the public
   * incident/maintenance DETAIL page - renders a system name; falls back to the
   * catalog name only when there is no override, so naming stays consistent with
   * the rest of the status page.
   */
  systemLabels: field
    .ui(z.record(z.string(), z.string().trim().max(120)), {
      label: "Public labels",
      description: "Shown publicly instead of the catalog name, keyed by system id.",
    })
    .default({}),
  limit: field
    .number({
      label: "Max items",
      unit: "items",
      integer: true,
      min: 1,
      max: 20,
      order: 1,
    })
    .default(5),
});

/**
 * The bespoke scope-tree editor of the event-feed widgets: one tri-state tree
 * over groups and their member systems that edits `systemIds`, `groupIds`,
 * `excludedSystemIds` and `systemLabels` together. The status-page frontend
 * contributes its renderer; a widget opts in with
 * {@link withWidgetEditorParts}.
 */
export const eventFeedScopeEditorPart = defineWidgetEditorPart({
  id: "statuspage.event-feed-scope",
  schema: EventFeedScopeSchema.pick({
    systemIds: true,
    groupIds: true,
    excludedSystemIds: true,
    systemLabels: true,
  }),
});

/**
 * The full config of an event-feed widget (scope + display options), with the
 * scope tree editor attached. The incidents and maintenance widgets build their
 * config from it in their own `*-common`.
 */
export function eventFeedWidgetConfigSchema() {
  return withWidgetEditorParts(
    EventFeedConfigSchema.extend(EventFeedScopeSchema.shape),
    [eventFeedScopeEditorPart],
  );
}

export const TextConfigSchema = z.object({
  /** Markdown, rendered SANITIZED on the public page (no raw HTML/JS). */
  markdown: field
    .textarea({
      label: "Text",
      description: "Markdown. Rendered sanitized: no raw HTML or scripts.",
      placeholder: "Markdown text…",
      maxLength: 20_000,
    })
    .default(""),
});

export const HeadingConfigSchema = z.object({
  text: field
    .ui(z.string().trim().max(200), { label: "Heading", placeholder: "Heading text" })
    .default(""),
  level: field
    .number({
      label: "Level",
      description: "1 is the largest heading, 3 the smallest.",
      integer: true,
      min: 1,
      max: 3,
    })
    .default(2),
});

export const LinkSchema = z.object({
  label: field.ui(z.string().trim().min(1).max(120), {
    label: "Label",
    placeholder: "Status history",
  }),
  url: field.ui(HttpUrlSchema, { label: "URL", placeholder: "https://…" }),
});
export const LinksConfigSchema = z.object({
  links: field.ui(z.array(LinkSchema).max(20), { label: "Links" }).default([]),
});

export const ImageConfigSchema = z.object({
  url: field.ui(HttpUrlSchema, {
    label: "Image URL",
    placeholder: "https://…/logo.png",
  }),
  alt: field
    .ui(z.string().trim().max(200), {
      label: "Alt text",
      description: "Describes the image for screen readers.",
    })
    .optional(),
  maxHeight: field
    .number({ label: "Max height", unit: "px", integer: true, min: 16, max: 400, advanced: true })
    .optional(),
});

export const DividerConfigSchema = z.object({});

// ===========================================================================
// Public DTO schemas (resolver output; the field allow-list)
// ===========================================================================

export const StatusItemDtoSchema = z.object({
  label: z.string(),
  status: PublicStatusSchema,
  uptimePct: z.number().optional(),
});

export const BannerDtoSchema = z.object({
  status: PublicStatusSchema,
  title: z.string(),
});

export const SystemHealthDtoSchema = z.object({
  systems: z.array(StatusItemDtoSchema),
  /** How many days each `uptimePct` covers, so the page can say so. */
  uptimeDays: z.number().int().positive().optional(),
});

export const GroupStatusDtoSchema = z.object({
  label: z.string(),
  status: PublicStatusSchema,
  systems: z.array(StatusItemDtoSchema),
  /** Echoes the config toggle so the renderer can collapse healthy groups. */
  collapseWhenHealthy: z.boolean().default(false),
});

export const UptimeBarSchema = z.object({
  date: z.string(),
  uptimePct: z.number(),
  status: PublicStatusSchema,
});
export const UptimeDtoSchema = z.object({
  label: z.string(),
  uptimePct: z.number(),
  bars: z.array(UptimeBarSchema),
  /**
   * The system's status right now. The bars are history: the latest one stays
   * red for the whole day after a short outage, so it says nothing about now.
   */
  currentStatus: PublicStatusSchema.optional(),
});

/** A public-safe timeline update: NO `createdBy` (that is an internal leak). */
export const PublicUpdateSchema = z.object({
  message: z.string(),
  statusChange: z.string().optional(),
  at: z.string(),
});

export const IncidentDtoItemSchema = z.object({
  id: z.string(),
  title: z.string(),
  status: z.string(),
  severity: z.string(),
  /**
   * Human label for `severity`, supplied by the owning plugin (a `minor`
   * incident reads "Informational"). Renderers fall back to the raw value.
   */
  severityLabel: z.string().optional(),
  /**
   * The status this OPEN incident gives the systems it affects, in the public
   * vocabulary (a major incident `degraded`, a critical one `major_outage`),
   * supplied by the owning plugin by the same rule the app uses. Absent for a
   * resolved or neutral (minor) incident. The overall banner counts it, so a
   * page never reads "All systems operational" during an open major incident.
   */
  impact: PublicStatusSchema.optional(),
  systems: z.array(z.string()),
  startedAt: z.string(),
  /** When the incident was resolved (present only for resolved incidents). */
  resolvedAt: z.string().optional(),
  /**
   * Long-form public description. Emitted by the DETAIL resolver for the
   * individual incident page; the block widget omits it to stay lean.
   */
  description: z.string().optional(),
  updates: z.array(PublicUpdateSchema),
});
export type IncidentDtoItem = z.infer<typeof IncidentDtoItemSchema>;
export const IncidentsDtoSchema = z.object({
  incidents: z.array(IncidentDtoItemSchema),
});

export const MaintenanceDtoItemSchema = z.object({
  id: z.string(),
  title: z.string(),
  status: z.string(),
  startAt: z.string(),
  endAt: z.string(),
  systems: z.array(z.string()),
  /**
   * What the maintenance involves. Emitted by the DETAIL resolver for the
   * individual maintenance page; the block widget omits it to stay lean.
   */
  description: z.string().optional(),
  updates: z.array(PublicUpdateSchema),
});
export type MaintenanceDtoItem = z.infer<typeof MaintenanceDtoItemSchema>;
export const MaintenanceDtoSchema = z.object({
  maintenances: z.array(MaintenanceDtoItemSchema),
});

export const TextDtoSchema = z.object({ markdown: z.string() });
export const HeadingDtoSchema = z.object({
  text: z.string(),
  level: z.number(),
});
export const LinksDtoSchema = LinksConfigSchema;
export const ImageDtoSchema = ImageConfigSchema;
export const DividerDtoSchema = z.object({});

/** Public DTO types, inferred from the schemas above (renderers are typed from these). */
export type BannerDto = z.infer<typeof BannerDtoSchema>;
export type SystemHealthDto = z.infer<typeof SystemHealthDtoSchema>;
export type GroupStatusDto = z.infer<typeof GroupStatusDtoSchema>;
export type UptimeDto = z.infer<typeof UptimeDtoSchema>;
export type IncidentsDto = z.infer<typeof IncidentsDtoSchema>;
export type MaintenanceDto = z.infer<typeof MaintenanceDtoSchema>;
export type TextDto = z.infer<typeof TextDtoSchema>;
export type HeadingDto = z.infer<typeof HeadingDtoSchema>;
export type LinksDto = z.infer<typeof LinksDtoSchema>;
export type ImageDto = z.infer<typeof ImageDtoSchema>;

// ===========================================================================
// Catalog: ids + metadata the builder lists
// ===========================================================================

/**
 * What a widget binds to (drives the builder's resource picker): `"none"` or a
 * kind the contributing plugin defines. An open string: the platform keeps no
 * list of kinds.
 */
export const WidgetBindingKindSchema = z.string().min(1).max(64);
export type WidgetBindingKind = z.infer<typeof WidgetBindingKindSchema>;

export const WidgetTypeDescriptorSchema = z.object({
  /** Qualified id, e.g. "statuspage.systemHealth". */
  id: z.string(),
  displayName: z.string(),
  description: z.string(),
  category: z.string(),
  binding: WidgetBindingKindSchema,
  /** The update category the widget feeds, when it declares one. */
  subscriptionCategory: SubscriptionCategoryDescriptorSchema.optional(),
  /**
   * The widget's config as JSON Schema (zod input mode, with every `field.*`
   * hint). The builder renders it with the shared field system; an agent
   * writes a block's `config` from it.
   */
  configSchema: z.record(z.string(), z.unknown()),
  /** The config a new block starts with: the schema's defaults. */
  defaultConfig: z.record(z.string(), z.unknown()),
  /**
   * A complete example config. Resource ids it cannot know are written as
   * `<resource.type id>` placeholders: replace each with a real id (see
   * `resourceFields`) before proposing a layout.
   */
  exampleConfig: z.record(z.string(), z.unknown()),
  /** The config fields that hold resource ids, and of which resource type. */
  resourceFields: z.array(WidgetResourceFieldSchema),
  /**
   * The config IS the public data (content widgets), so the builder previews
   * the block from its config; other widgets show live data only once published.
   */
  previewFromConfig: z.boolean(),
});
export type WidgetTypeDescriptor = z.infer<typeof WidgetTypeDescriptorSchema>;

/** Stable ids for the built-in widget types (qualified by the plugin id). */
export const BUILTIN_WIDGET_IDS = {
  banner: "statuspage.banner",
  systemHealth: "statuspage.systemHealth",
  groupStatus: "statuspage.groupStatus",
  uptime: "statuspage.uptime",
  incidents: "statuspage.incidents",
  maintenance: "statuspage.maintenance",
  text: "statuspage.text",
  heading: "statuspage.heading",
  links: "statuspage.links",
  image: "statuspage.image",
  divider: "statuspage.divider",
} as const;
