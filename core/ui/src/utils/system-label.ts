/**
 * Label shown for a system id the caller cannot resolve to a name. A feature
 * page (incidents, maintenance, SLOs, ...) may reference a system the viewer is
 * not allowed to read: the catalog list omits it, and printing the raw id (or
 * nothing) leaves the row unreadable. This keeps the wording identical on every
 * page.
 */
export const HIDDEN_SYSTEM_LABEL = "A system you can't see";

/**
 * Resolve a system id to its display name from the systems the caller may read,
 * falling back to {@link HIDDEN_SYSTEM_LABEL} for any id that is not in the list.
 */
export function resolveSystemLabel({
  systems,
  systemId,
}: {
  systems: ReadonlyArray<{ id: string; name: string }>;
  systemId: string;
}): string {
  return systems.find((system) => system.id === systemId)?.name ??
    HIDDEN_SYSTEM_LABEL;
}
