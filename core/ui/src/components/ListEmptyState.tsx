import React from "react";
import { Inbox } from "lucide-react";
import { emptyStateTitle, type ReadScope } from "@checkstack/frontend-api";
import { EmptyState } from "./EmptyState";

interface ListEmptyStateProps {
  /**
   * The name of the resource type the list would display (e.g. `"checks"`,
   * `"incidents"`). Drives the default `"No {resource} yet"` headline.
   */
  resource: string;
  /**
   * Optional supplemental description rendered beneath the headline.
   */
  description?: React.ReactNode;
  /**
   * Optional action area, typically a primary CTA button such as
   * "New health check".
   */
  actions?: React.ReactNode;
  /**
   * Optional icon override. Defaults to the lucide `Inbox` glyph so callers
   * don't have to pick one for every list.
   */
  icon?: React.ReactNode;
  /**
   * The scope of the read the list comes from (a ready read's `scope`).
   * `visible` (a result filtered to the caller's team grants) words the
   * headline "No {resource} you can see": an empty filtered list is not a
   * global all-clear. Default `all`.
   */
  scope?: ReadScope;
  /**
   * `actions` IS the page's "Create X" call to action: the page's header
   * `createAction` is hidden while this shows (see {@link EmptyState}). Leave
   * it off for a "no results match your filters" state, whose actions
   * ("Clear filters") are not the create action.
   */
  ownsCreateAction?: boolean;
}

/**
 * ListEmptyState - the canonical empty state for a list-shaped resource.
 *
 * Thin wrapper around {@link EmptyState} that supplies a consistent
 * "No {resource} yet" headline and a sensible default icon. Use this on
 * any page that renders a list and may have zero items so the UX stays
 * uniform across plugins. Render it only for a READY read: a failed or
 * denied read is not an empty list.
 */
export const ListEmptyState: React.FC<ListEmptyStateProps> = ({
  resource,
  description,
  actions,
  icon,
  scope = "all",
  ownsCreateAction = false,
}) => {
  const resolvedIcon = icon ?? <Inbox className="h-10 w-10" />;

  return (
    <EmptyState
      title={emptyStateTitle({ resource, scope })}
      description={description}
      icon={resolvedIcon}
      actions={actions}
      ownsCreateAction={ownsCreateAction}
    />
  );
};
