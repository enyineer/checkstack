/**
 * How a team grant on one object is named in the UI. Never a raw id: a grant
 * names its object by the owning plugin's display name, or - when that object no
 * longer exists - by what it was ("Deleted incident").
 */

/**
 * A resource-type label as running text: "Incident" -> "incident", but an
 * acronym or product name ("SLO", "GitOps") keeps its capitals.
 */
export function lowerLabel({ label }: { label: string }): string {
  return /[A-Z]/.test(label.slice(1))
    ? label
    : label.charAt(0).toLowerCase() + label.slice(1);
}

export interface GrantNameInput {
  objectId: string;
  /** Names the owning plugin resolved, by object id. */
  names: Readonly<Record<string, string>>;
  /** Ids the owning plugin confirmed no longer exist. */
  missing: ReadonlySet<string>;
  /** The name lookup has answered (false while it is loading). */
  loaded: boolean;
  /** Singular label of the resource type, e.g. "Incident". */
  typeLabel: string;
}

export interface GrantName {
  text: string;
  /** The object is gone: the grant can only be removed. */
  deleted: boolean;
}

export function grantName({
  objectId,
  names,
  missing,
  loaded,
  typeLabel,
}: GrantNameInput): GrantName {
  const resolved = names[objectId];
  if (resolved !== undefined) return { text: resolved, deleted: false };
  if (missing.has(objectId)) {
    return { text: `Deleted ${lowerLabel({ label: typeLabel })}`, deleted: true };
  }
  if (!loaded) return { text: "Loading...", deleted: false };
  return { text: `Unnamed ${lowerLabel({ label: typeLabel })}`, deleted: false };
}
