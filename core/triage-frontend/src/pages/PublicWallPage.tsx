import React, { useEffect, useState } from "react";
import { usePluginClient } from "@checkstack/frontend-api";
import { TriageApi } from "@checkstack/triage-common";
import { Skeleton, ThemeProvider, useNow } from "@checkstack/ui";
import {
  WALL_DEFAULT_REFRESH_SECONDS,
  wallPausedAt,
  wallTokenFromHash,
} from "../logic/wall.logic";
import { WallMessage, WallView } from "../components/WallView";

const REFRESH_MS = WALL_DEFAULT_REFRESH_SECONDS * 1000;

/** The token in the URL fragment, kept in sync with `hashchange`. */
function useHashToken(): string | null {
  const [token, setToken] = useState(() =>
    wallTokenFromHash({ hash: globalThis.location?.hash ?? "" }),
  );
  useEffect(() => {
    const onChange = () =>
      setToken(wallTokenFromHash({ hash: globalThis.location?.hash ?? "" }));
    globalThis.addEventListener("hashchange", onChange);
    return () => globalThis.removeEventListener("hashchange", onChange);
  }, []);
  return token;
}

const PublicWallBody: React.FC = () => {
  const token = useHashToken();
  const now = useNow({ intervalMs: 10_000 });
  const client = usePluginClient(TriageApi);
  const query = client.getWallLinkSnapshot.useQuery(
    { token: token ?? "" },
    {
      enabled: token !== null,
      refetchInterval: (state) => {
        const data = state.state.data;
        return data?.state === "rate_limited"
          ? Math.max(REFRESH_MS, data.retryAfterSeconds * 1000)
          : REFRESH_MS;
      },
      refetchIntervalInBackground: true,
      placeholderData: (previous) => previous,
    },
  );

  if (token === null) {
    return (
      <WallMessage
        title="Wall link incomplete"
        detail="This address has no wall token. Open the full link you were given."
      />
    );
  }
  const data = query.data;
  if (!data) {
    return query.isError ? (
      <WallMessage
        title="Wall unavailable"
        detail="The wall could not load. It retries on the next refresh."
      />
    ) : (
      <div className="space-y-4">
        <Skeleton className="h-16 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }
  if (data.state === "unavailable") {
    return (
      <WallMessage
        title="Wall link unavailable"
        detail="This wall link does not exist, was revoked or has expired. Ask the person who shared it for a new one."
      />
    );
  }
  if (data.state === "rate_limited") {
    return (
      <WallMessage
        title="Too many screens on one link"
        detail={`This link is read too often. The wall retries in ${data.retryAfterSeconds} s. Give each group of screens its own link.`}
      />
    );
  }
  const lastUpdatedAt =
    query.dataUpdatedAt > 0 ? new Date(query.dataUpdatedAt) : undefined;
  return (
    <WallView
      snapshot={data.snapshot}
      lastUpdatedAt={lastUpdatedAt}
      pausedAt={wallPausedAt({ lastUpdatedAt, refreshMs: REFRESH_MS, now })}
    />
  );
};

/**
 * The anonymous wall a wall link opens (`/triage/wall#<token>`): no sign-in,
 * no app chrome, forced dark (not persisted). Everything shown comes from the
 * link's frozen scope through the server's public-safe snapshot.
 */
export const PublicWallPage: React.FC = () => (
  <ThemeProvider forcedTheme="dark">
    <div className="min-h-dvh bg-background p-4 font-sans text-foreground md:p-6">
      <PublicWallBody />
    </div>
  </ThemeProvider>
);
