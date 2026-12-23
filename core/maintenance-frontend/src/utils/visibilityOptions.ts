import { visibilityLabel } from "@checkstack/ui";
import type { MaintenanceVisibility } from "@checkstack/maintenance-common";

/**
 * Audience options offered for a maintenance update or hotlink in the editor.
 * Mirrors the `MaintenanceVisibilityEnum` values; the labels are the user-facing
 * copy.
 */
export const MAINTENANCE_VISIBILITY_OPTIONS: {
  value: MaintenanceVisibility;
  label: string;
}[] = [
  { value: "public", label: visibilityLabel({ visibility: "public" }) },
  { value: "logged_in", label: visibilityLabel({ visibility: "logged_in" }) },
  { value: "internal", label: `${visibilityLabel({ visibility: "internal" })} (managers only)` },
];
