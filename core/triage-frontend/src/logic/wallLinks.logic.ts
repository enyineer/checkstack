import { requiredMessage } from "@checkstack/common";
import type { StatusOrNeutral } from "@checkstack/common";
import {
  isHomeWallLinkScope,
  type WallLink,
  type WallLinkScope,
} from "@checkstack/triage-common";

/** Expiry choices offered when creating a link (days); `0` = never. */
export const WALL_LINK_EXPIRY_CHOICES: readonly number[] = [0, 7, 30, 90, 365];

/** PURE: the label of one expiry choice. */
export function expiryChoiceLabel(days: number): string {
  return days === 0 ? "Never (until revoked)" : `${days} days`;
}

/** PURE: the status chip of a link. */
export function wallLinkStatusDisplay({
  link,
}: {
  link: Pick<WallLink, "status">;
}): { status: StatusOrNeutral; label: string } {
  if (link.status === "revoked") return { status: "neutral", label: "Revoked" };
  if (link.status === "expired") return { status: "down", label: "Expired" };
  return { status: "up", label: "Active" };
}

/** PURE: active links first, then newest first. */
export function sortWallLinks(links: readonly WallLink[]): WallLink[] {
  const rank = { active: 0, expired: 1, revoked: 2 } as const;
  return links.toSorted(
    (a, b) =>
      rank[a.status] - rank[b.status] ||
      b.createdAt.getTime() - a.createdAt.getTime(),
  );
}

/**
 * PURE: a one-line summary of a link's frozen scope, naming the systems or
 * teams the viewer can still resolve and counting the rest.
 */
export function wallLinkScopeSummary({
  scope,
  names,
  viewTarget,
}: {
  scope: WallLinkScope;
  names: ReadonlyMap<string, string>;
  /**
   * For a contributed view: the view's label and the target its scope points
   * at (from the view's own `targetIdOf`). Absent for a Home link.
   */
  viewTarget?: { label: string; targetId: string | undefined };
}): string {
  if (!isHomeWallLinkScope(scope)) {
    const target =
      viewTarget?.targetId === undefined ? undefined : names.get(viewTarget.targetId);
    const label = viewTarget?.label ?? "View";
    return target ? `${label}: ${target}` : `A ${label.toLowerCase()}`;
  }
  const ids = scope.kind === "systems" ? scope.systemIds : scope.teamIds;
  const noun =
    scope.kind === "systems"
      ? ids.length === 1
        ? "system"
        : "systems"
      : ids.length === 1
        ? "team"
        : "teams";
  const known = ids.flatMap((id) => {
    const name = names.get(id);
    return name ? [name] : [];
  });
  if (known.length === 0) return `${ids.length} ${noun}`;
  const shown = known.slice(0, 2).join(", ");
  const rest = ids.length - Math.min(known.length, 2);
  return rest > 0 ? `${shown} +${rest} more` : shown;
}

/** PURE: validate the create form; returns every problem, keyed by field. */
export function validateWallLinkDraft({
  name,
  selectedIds,
  kind,
}: {
  name: string;
  /** The picked ids (systems, teams, or the one dashboard). */
  selectedIds: readonly string[];
  /** `systems`, `teams`, or the label noun of a contributed view ("dashboard"). */
  kind: string;
}): { name?: string; scope?: string } {
  const errors: { name?: string; scope?: string } = {};
  const trimmed = name.trim();
  if (trimmed === "") errors.name = "Enter a name, e.g. the screen it runs on.";
  else if (trimmed.length > 100) errors.name = "Use at most 100 characters.";
  if (selectedIds.length === 0) {
    errors.scope =
      kind === "systems"
        ? requiredMessage({ field: "at least one system", verb: "choose" })
        : kind === "teams"
          ? requiredMessage({ field: "at least one team", verb: "choose" })
          : requiredMessage({ field: kind, verb: "choose" });
  }
  return errors;
}

/**
 * PURE: which validation errors to show. The name error shows once the field
 * was left or a submit was attempted; the scope error (nothing picked yet)
 * shows only after a submit attempt, so a freshly opened or switched form
 * never greets the user with an error for a field they have not reached.
 */
export function visibleWallLinkErrors({
  errors,
  nameTouched,
  submitted,
}: {
  errors: { name?: string; scope?: string };
  nameTouched: boolean;
  submitted: boolean;
}): { name?: string; scope?: string } {
  return {
    ...(errors.name && (nameTouched || submitted) ? { name: errors.name } : {}),
    ...(errors.scope && submitted ? { scope: errors.scope } : {}),
  };
}

/**
 * PURE: the full URL to open on the wall screen. The token goes in the
 * fragment so it never reaches server logs or a Referer header.
 */
export function wallLinkUrl({
  origin,
  wallPath,
  token,
}: {
  origin: string;
  wallPath: string;
  token: string;
}): string {
  return `${origin}${wallPath}#${encodeURIComponent(token)}`;
}
