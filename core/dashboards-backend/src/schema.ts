import { index, jsonb, pgTable, text, timestamp } from "drizzle-orm/pg-core";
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
 * Home-dashboard choices. `scope` is `"global"` for the organization-wide
 * default or `"user:<userId>"` for one user's personal choice, so both levels
 * live in one shared table (every pod reads the same answer). Deleting a
 * dashboard drops every choice that pointed at it.
 */
export const homeDashboards = pgTable("home_dashboards", {
  scope: text("scope").primaryKey(),
  dashboardId: text("dashboard_id")
    .notNull()
    .references(() => dashboards.id, { onDelete: "cascade" }),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});
