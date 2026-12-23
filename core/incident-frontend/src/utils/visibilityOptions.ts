import { visibilityLabel } from "@checkstack/ui";
import type { IncidentVisibility } from "@checkstack/incident-common";

/**
 * Audience options offered for an incident update or hotlink in the editor.
 * Mirrors the `IncidentVisibilityEnum` values; the labels are the user-facing
 * copy.
 */
export const INCIDENT_VISIBILITY_OPTIONS: {
  value: IncidentVisibility;
  label: string;
}[] = [
  { value: "public", label: visibilityLabel({ visibility: "public" }) },
  { value: "logged_in", label: visibilityLabel({ visibility: "logged_in" }) },
  { value: "internal", label: `${visibilityLabel({ visibility: "internal" })} (managers only)` },
];
