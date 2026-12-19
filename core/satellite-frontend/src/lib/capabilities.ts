/**
 * Satellite capability presentation: the agent advertises an opaque list of
 * capability ids (see the satellite protocol's `authenticate.capabilities`),
 * stored on the satellite row and surfaced here as human-readable badges. The
 * mapping is pure so it can be unit-tested and shared by the list, mobile card
 * and edit ("detail") surfaces without duplicating copy.
 */

export interface CapabilityMeta {
  /** The advertised capability id (matches the agent's env-driven flags). */
  id: string;
  /** Short badge label. */
  label: string;
  /** One-line explainer of what advertising this capability enables. */
  description: string;
}

/**
 * The satellite plugin knows NO capability: the label and explainer of an
 * advertised id come from the plugin that serves it
 * (`listCapabilityDescriptions`, fed by `SatelliteCapabilityHandler.advertises`).
 * An id nobody describes (a newer agent, an uninstalled plugin) still renders
 * as a badge using the raw id, so the surface degrades gracefully across
 * version skew.
 */

export interface CapabilityBadge {
  /** The advertised capability id. */
  id: string;
  /** Human label for a known capability, else the raw id. */
  label: string;
  /** Explainer for a known capability, or `null` for an unrecognised id. */
  description: string | null;
  /** True when the id is one this UI knows how to describe. */
  known: boolean;
}

/**
 * Map a satellite's advertised capability ids to ordered badge descriptors:
 * described capabilities first (in the served order), then any unrecognised ids
 * in advertised order. Duplicate ids collapse to a single badge.
 */
export function toCapabilityBadges({
  capabilities,
  described,
}: {
  capabilities: string[];
  /** Descriptions served by the backend, in their display order. */
  described: readonly CapabilityMeta[];
}): CapabilityBadge[] {
  const advertised = new Set(capabilities);
  const describedIds = new Set(described.map((c) => c.id));

  const known: CapabilityBadge[] = described
    .filter((c) => advertised.has(c.id))
    .map((c) => ({
      id: c.id,
      label: c.label,
      description: c.description,
      known: true,
    }));

  const unknown: CapabilityBadge[] = [];
  const seenUnknown = new Set<string>();
  for (const id of capabilities) {
    if (describedIds.has(id) || seenUnknown.has(id)) continue;
    seenUnknown.add(id);
    unknown.push({ id, label: id, description: null, known: false });
  }

  return [...known, ...unknown];
}

/** True when the satellite advertises the given capability id. */
export function hasCapability(
  capabilities: string[],
  capabilityId: string,
): boolean {
  return capabilities.includes(capabilityId);
}
