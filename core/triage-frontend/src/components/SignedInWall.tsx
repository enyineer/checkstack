import { loadErrorText } from "@checkstack/common";
import React from "react";
import { useGlobalScope, usePluginClient } from "@checkstack/frontend-api";
import { TriageApi } from "@checkstack/triage-common";
import { Skeleton, useNow } from "@checkstack/ui";
import { useHomeScope } from "../hooks/useHomeScope";
import {
  isUnauthorizedError,
  wallPausedAt,
  wallRefreshMs,
} from "../logic/wall.logic";
import { WallMessage, WallView } from "./WallView";

/**
 * Home in wall (kiosk) mode (`/?kiosk`): the caller's scope and the top bar's
 * environment, polled at `?refresh` (default 30 s) on top of the live
 * `TRIAGE_ISSUES_CHANGED` updates. Keeps the normal session; when it expires
 * the wall says so instead of redirecting (no sign-in loop on a TV).
 */
export const SignedInWall: React.FC = () => {
  const scope = useGlobalScope();
  const { requested } = useHomeScope();
  const refreshMs = wallRefreshMs({ refreshSeconds: scope.refreshSeconds });
  const now = useNow({ intervalMs: 10_000 });

  const client = usePluginClient(TriageApi);
  const query = client.getWall.useGatedQuery(
    { scope: requested, environmentId: scope.environmentId },
    {
      refetchInterval: refreshMs,
      // A TV keeps polling even when nobody focuses the window.
      refetchIntervalInBackground: true,
      keepPrevious: true,
      // A screen keeps what it showed when a refresh fails ("Paused at ...").
      // A refused refresh (an expired session) still replaces it.
      keepOnError: true,
    },
  );

  if (query.state === "denied") {
    // A guest, or a caller without the issues rule or any system grant.
    return (
      <WallMessage
        title="Wall unavailable"
        detail="You cannot see the wall in this browser. Sign in with an account that can, or ask a manager for a wall link."
      />
    );
  }
  if (query.state === "error") {
    return isUnauthorizedError({ error: query.error }) ? (
      <WallMessage
        title="Session expired"
        detail="Sign in again in this browser, then reload the wall. For a screen without a signed-in user, ask a manager for a wall link."
      />
    ) : (
      <WallMessage
        title="Wall unavailable"
        detail={`${loadErrorText({ thing: "the wall" })} It retries on the next refresh.`}
      />
    );
  }
  if (query.state !== "ready") {
    return (
      <div className="space-y-4">
        <Skeleton className="h-16 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }
  const lastUpdatedAt =
    query.dataUpdatedAt > 0 ? new Date(query.dataUpdatedAt) : undefined;
  return (
    <WallView
      snapshot={query.data}
      lastUpdatedAt={lastUpdatedAt}
      pausedAt={wallPausedAt({ lastUpdatedAt, refreshMs, now })}
      framed
    />
  );
};
