import { z } from "zod";
import { field } from "@checkstack/common";
import { catalogResourceTypes } from "@checkstack/catalog-common";

/**
 * Config schemas of the status-page widgets the health-check plugin
 * contributes (banner, system health, group status, uptime). ONE definition
 * each: the backend widget parses stored configs with it, `listWidgetTypes`
 * serves it to the builder and to agents, and the layout dry run validates
 * against it.
 *
 * A widget shows systems publicly, so editing one needs the Editor role on
 * every system it shows: the pickers offer systems the person may `manage`.
 */

/**
 * A bound system with an OPTIONAL public label override. Defaulting to the
 * system's own name risks leaking an internal name (e.g. `prod-db-01.internal`);
 * the override lets operators present a clean public label.
 */
export const SystemBindingSchema = z.object({
  systemId: field.resource({
    type: catalogResourceTypes.system,
    action: "manage",
    label: "System",
  }),
  label: field
    .ui(z.string().trim().max(120), {
      label: "Public label",
      description: "Shown instead of the system name. Leave empty to use the catalog name.",
    })
    .optional(),
});
export type SystemBinding = z.infer<typeof SystemBindingSchema>;

export const BannerConfigSchema = z.object({
  /** Systems whose health rolls up into the overall banner. Empty = no rollup. */
  systemIds: field
    .resource({
      type: catalogResourceTypes.system,
      action: "manage",
      multiple: true,
      label: "Systems",
      description: "Their health rolls up into the banner.",
    })
    .default([]),
  /** Optional title override (else a status-derived label is shown). */
  title: field
    .ui(z.string().trim().max(160), {
      label: "Title",
      description: "Leave empty to show a title that follows the status.",
      placeholder: "All systems operational",
    })
    .optional(),
});

export const SystemHealthConfigSchema = z.object({
  items: field
    .ui(z.array(SystemBindingSchema), {
      label: "Systems",
      description: "One status row per system.",
    })
    .default([]),
  /** Show a small uptime % next to each system. */
  showUptime: field.boolean({ label: "Show uptime %" }).default(false),
});

export const GroupStatusConfigSchema = z.object({
  groupId: field.resource({
    type: catalogResourceTypes.group,
    action: "read",
    label: "Group",
  }),
  label: field
    .ui(z.string().trim().max(120), {
      label: "Public label",
      description: "Shown instead of the group name.",
    })
    .optional(),
  /**
   * Collapse the member rows (keeping the group header pill) while every member
   * is operational. Members are revealed automatically when any member is not
   * operational (an issue or maintenance), and can always be expanded manually.
   */
  collapseWhenHealthy: field
    .boolean({ label: "Collapse systems when all operational" })
    .default(false),
});

export const UptimeConfigSchema = z.object({
  systemId: field.resource({
    type: catalogResourceTypes.system,
    action: "manage",
    label: "System",
  }),
  label: field
    .ui(z.string().trim().max(120), {
      label: "Public label",
      description: "Shown instead of the system name.",
    })
    .optional(),
  /** Days of history to show as daily bars (stored in days; status-page standard is 90). */
  days: field
    .duration({
      label: "History",
      description: "How far back the daily uptime bars go.",
      storedAs: "d",
      presets: ["7d", "30d", "60d", "90d"],
      min: "1d",
      max: "90d",
      integer: true,
    })
    .default(90),
});
