/**
 * Porcelain status mappers for this package's domain vocabularies
 * (see `@checkstack/common` `status.ts` and the status-model docs page).
 * Pure and exhaustive: each table is typed against the domain enum, so a
 * new enum value fails to compile until it is mapped.
 */
import type { StatusKind } from "@checkstack/common";
import type { PublicStatus } from "./widget-types";

const PUBLIC_STATUS_KIND: Readonly<Record<PublicStatus, StatusKind>> = {
  operational: "up",
  degraded: "degraded",
  partial_outage: "down",
  major_outage: "down",
  maintenance: "maintenance",
  unknown: "nodata",
};

/**
 * A public status-page state as a Porcelain status kind (maintenance is
 * the gray hatched glyph, never blue). A partial outage shares the color of a
 * major one, because something is down; the public page draws its own sign for
 * it (`PublicStatusGlyph`), so the two never look the same.
 */
export function publicStatusToKind({ status }: { status: PublicStatus }): StatusKind {
  return PUBLIC_STATUS_KIND[status];
}
