import React from "react";
import type { GatedRead } from "@checkstack/frontend-api";
import { resourceThing } from "@checkstack/common/host";
import { QueryErrorState } from "./QueryErrorState";

export interface RefreshFailedNoticeProps {
  /** The read of the page, with `keepOnError: true`. */
  read: GatedRead<unknown>;
  /** What may be out of date: "this incident", "systems". */
  resource?: string;
  className?: string;
}

/**
 * Says that a page kept its last data because asking again failed, with "Try
 * again". Renders nothing while the data is current. Put it above the content
 * of a page that shows a `keepOnError` read without a `QueryBoundary`.
 *
 * ```tsx
 * const read = usePluginClient(StationApi).getStation.useGatedQuery({ id }, { keepOnError: true });
 * <RefreshFailedNotice read={read} resource="this station" />
 * ```
 */
export function RefreshFailedNotice({
  read,
  resource,
  className,
}: RefreshFailedNoticeProps): React.ReactElement | null {
  if (read.state !== "ready" || !read.refreshError) return null;
  return (
    <QueryErrorState
      error={read.refreshError}
      title={`Could not refresh ${resource === undefined ? "this" : resourceThing({ resource })}.`}
      hint="You see what was loaded last."
      onRetry={() => void read.refetch()}
      className={className}
    />
  );
}
