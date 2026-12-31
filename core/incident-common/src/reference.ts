/**
 * Human incident references (`INC-208`).
 *
 * Every incident gets a per-instance sequence number when it is created
 * (existing incidents were numbered in creation order by the migration that
 * introduced it). The reference is what people say and type: the UI shows it,
 * the command palette and `incident.list` search find it, and `incident.get`
 * accepts it in place of the uuid.
 */

/** Prefix of every incident reference. */
export const INCIDENT_REFERENCE_PREFIX = "INC-";

/** `INC-<n>` for an incident number. */
export function formatIncidentReference({ number }: { number: number }): string {
  return `${INCIDENT_REFERENCE_PREFIX}${number}`;
}

const REFERENCE_PATTERN = /^inc-?(\d{1,9})$/i;

/**
 * The incident number a reference names, or undefined when `value` is not a
 * reference. Accepts `INC-208`, `inc-208` and `INC208` (surrounding whitespace
 * ignored). A bare number is NOT a reference here (it could be part of a
 * title); search treats bare numbers separately.
 */
export function parseIncidentReference(value: string): number | undefined {
  const match = REFERENCE_PATTERN.exec(value.trim());
  if (!match) return undefined;
  const number = Number.parseInt(match[1], 10);
  return number > 0 ? number : undefined;
}

/**
 * The incident number a SEARCH term may name: a reference (`INC-208`) or a
 * bare positive number (`208`, `#208`). Undefined for anything else.
 */
export function incidentNumberFromSearch(term: string): number | undefined {
  const fromReference = parseIncidentReference(term);
  if (fromReference !== undefined) return fromReference;
  const bare = /^#?(\d{1,9})$/.exec(term.trim());
  if (!bare) return undefined;
  const number = Number.parseInt(bare[1], 10);
  return number > 0 ? number : undefined;
}
