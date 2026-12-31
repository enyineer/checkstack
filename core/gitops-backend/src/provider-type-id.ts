/**
 * The two provider types of 0.x and their ids since types come from plugins.
 *
 * The database keeps the OLD value. A 0.x replica that still runs during a
 * rolling upgrade reads every type but the first as the second, so with a new value
 * it would send the token to the wrong host. Everything above the column
 * only sees the qualified id.
 */
const LEGACY_TYPE_IDS: ReadonlyMap<string, string> = new Map(
  Object.entries({
    github: "gitops-github.github",
    gitlab: "gitops-gitlab.gitlab",
  }),
);
const STORED_TYPE_IDS: ReadonlyMap<string, string> = new Map(
  [...LEGACY_TYPE_IDS].map(([stored, id]) => [id, stored]),
);

/** The qualified id of a stored (or 0.x) type value. */
export const readProviderTypeId = (stored: string): string =>
  LEGACY_TYPE_IDS.get(stored) ?? stored;

/** The value the database (and a 0.x client) knows a type by. */
export const storedProviderTypeId = (id: string): string =>
  STORED_TYPE_IDS.get(id) ?? id;
