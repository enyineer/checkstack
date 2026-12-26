import React from "react";
import { Users2, Lock } from "lucide-react";
import type { ResourceOwnership } from "../hooks/useResourcesManagedBy";
import { ownershipPhrase } from "../lib/ownership-phrase.logic";

export interface ResourceOwnerBadgeProps {
  /** The row's ownership from `useResourcesManagedBy().getOwnership(id)`. */
  ownership: ResourceOwnership | undefined;
  /** Shown instead once it is known that no team owns it, usually `NO_TEAM_LABEL`. Default: nothing. */
  empty?: React.ReactNode;
}

/**
 * Compact per-row owner pill for management tables (catalog Groups /
 * Environments). Renders nothing (or `empty`) for an unowned/globally-open resource.
 * Until the ownership is known (loading, failed) it renders nothing at all: that
 * is not "no owning team". Fed by the batched
 * {@link useResourcesManagedBy} hook — never queries on its own, so it is safe
 * to render once per row without an N+1.
 */
export const ResourceOwnerBadge: React.FC<ResourceOwnerBadgeProps> = ({
  ownership,
  empty = null,
}) => {
  if (!ownership) return null;
  const phrase = ownershipPhrase({
    ownership: {
      kind: ownership.summary.kind,
      teams: ownership.teams,
    },
  });
  if (!phrase) return <>{empty}</>;
  const isPrivate = phrase.kind === "private";
  const Icon = isPrivate ? Lock : Users2;
  const title =
    phrase.kind === "private"
      ? `${phrase.text}: only these teams can view or change it`
      : phrase.kind === "owned"
        ? `${phrase.text}: only this team can rename, delete or share it`
        : `${phrase.text}: they can change it`;
  const label = phrase.teamsText;
  return (
    <span
      title={title}
      className="inline-flex max-w-[12rem] items-center gap-1 rounded bg-secondary px-1.5 py-0.5 text-xs font-medium text-secondary-foreground"
    >
      <Icon aria-hidden className="h-3 w-3 shrink-0 text-muted-foreground" />
      <span className="truncate">{label}</span>
    </span>
  );
};
