import {
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
} from "drizzle-orm/pg-core";
import type {
  DashboardSettings,
  DashboardVisibility,
  Panel,
} from "@checkstack/dashboards-common";

/**
 * User-built dashboards, one row per dashboard. The panel layout is a single
 * JSONB document (validated by `PanelListSchema` at the RPC boundary) - panels
 * are always read and written as a whole, never queried individually.
 */
export const dashboards = pgTable(
  "dashboards",
  {
    id: text("id").primaryKey(),
    /** Owning catalog system; null for a global (system-less) dashboard. */
    systemId: text("system_id"),
    title: text("title").notNull(),
    description: text("description"),
    tags: jsonb("tags").$type<string[]>().notNull().default([]),
    panels: jsonb("panels").$type<Panel[]>().notNull().default([]),
    /** Who can view it besides its teams (see `DashboardVisibilitySchema`). */
    visibility: text("visibility")
      .$type<DashboardVisibility>()
      .notNull()
      .default("authenticated"),
    visibleRoleIds: jsonb("visible_role_ids").$type<string[]>().notNull().default([]),
    settings: jsonb("settings").$type<DashboardSettings>().notNull(),
    createdBy: text("created_by"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [index("dashboards_system_id_idx").on(t.systemId)],
);

/**
 * Dashboards pinned to Home, below the triage list. `scope` is `"global"` for
 * the organization-wide default pins or `"user:<userId>"` for one user's own
 * pins (the same scoping as the old single home choice), ordered by
 * `position`. Every pod reads the same shared rows. Deleting a dashboard drops
 * every pin of it.
 */
export const homeDashboardPins = pgTable(
  "home_dashboard_pins",
  {
    scope: text("scope").notNull(),
    dashboardId: text("dashboard_id")
      .notNull()
      .references(() => dashboards.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [primaryKey({ columns: [t.scope, t.dashboardId] })],
);

/**
 * One row per user scope that has its OWN pin list, even an empty one. It is
 * what tells "unpinned everything" (an empty own list: Home shows no
 * dashboard) apart from "never chose" (no row: Home shows the organization's
 * default pins). Resetting to the default deletes the row and the pins.
 */
export const homePinLists = pgTable("home_pin_lists", {
  scope: text("scope").primaryKey(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});
