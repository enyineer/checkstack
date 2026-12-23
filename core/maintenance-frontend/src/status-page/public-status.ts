import type { StatusOrNeutral } from "@checkstack/common";
import {
  MaintenanceStatusEnum,
  type MaintenanceStatus,
} from "@checkstack/maintenance-common";
import { presentMaintenanceStatus } from "../utils/badges";

/**
 * Maintenance status -> status + label for the PUBLIC status page.
 *
 * The public DTO carries the status as a plain string (the page may be served
 * by a newer or older backend than this bundle), so these accept any string and
 * fall back to the grey `nodata` status for one this build does not know. For a
 * known status the mapping IS the app's canonical one
 * (`presentMaintenanceStatus`), so a window reads the same on the public page
 * as everywhere else. Maintenance carries no severity, so its lifecycle is the
 * one dimension that gets the hue (see the "at most one coloured dimension per
 * row" rule on `StatusBadge`).
 */

function known(status: string): MaintenanceStatus | undefined {
  const parsed = MaintenanceStatusEnum.safeParse(status);
  return parsed.success ? parsed.data : undefined;
}

/** Resolves a maintenance status to its status, defaulting to `nodata`. */
export function maintenanceStatusKind(status: string): StatusOrNeutral {
  const value = known(status);
  return value ? presentMaintenanceStatus(value).status : "nodata";
}

/**
 * Resolves a maintenance status to its display label. Falls back to the raw
 * value so an unrecognised status still reads as something rather than blank.
 */
export function maintenanceStatusLabel(status: string): string {
  const value = known(status);
  return value ? presentMaintenanceStatus(value).label : status.replace("_", " ");
}

/** The update timeline's mapping of a raw `statusChange` to colour and label. */
export const MAINTENANCE_STATUS_PRESENTER = {
  kind: maintenanceStatusKind,
  label: maintenanceStatusLabel,
};

/**
 * The detail kind the maintenance widget declares on its items (`detailKind` on
 * the backend widget) and the public detail page is contributed for: the
 * `<kind>` of `/<kind>/<id>`.
 */
export const MAINTENANCE_DETAIL_KIND = "maintenance";
