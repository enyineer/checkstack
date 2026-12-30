import React, { useEffect, useMemo, useState } from "react";
import { usePluginClient, useSlotExtensions, useWallZoomStyle } from "@checkstack/frontend-api";
import { resolveRoute, loadErrorText } from "@checkstack/common";
import {
  TriageApi,
  triageRoutes,
  WallLinkViewSlot,
  type WallLinkViewProps,
} from "@checkstack/triage-common";
import { Skeleton, ThemeProvider, useNow, standaloneLinkClass } from "@checkstack/ui";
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

type ViewExtension = ReturnType<typeof useSlotExtensions<typeof WallLinkViewSlot>>[number];

/** Renders a view extension, resolving a lazy one once (not per render). */
const WallViewExtension: React.FC<
  WallLinkViewProps & { extension: ViewExtension }
> = ({ extension, ...props }) => {
  const Lazy = useMemo(
    () => (extension.load ? React.lazy(extension.load) : undefined),
    [extension.load],
  );
  const Eager = extension.component;
  return (
    <React.Suspense fallback={<Skeleton className="h-64 w-full" />}>
      {Lazy ? <Lazy {...props} /> : Eager ? <Eager {...props} /> : undefined}
    </React.Suspense>
  );
};

const PublicWallBody: React.FC = () => {
  const token = useHashToken();
  const viewExtensions = useSlotExtensions(WallLinkViewSlot);
  const now = useNow({ intervalMs: 10_000 });
  const client = usePluginClient(TriageApi);
  const query = client.getWallLinkSnapshot.useGatedQuery(
    { token: token ?? "" },
    {
      enabled: token !== null,
      refetchInterval: (data) =>
        data?.state === "rate_limited"
          ? Math.max(REFRESH_MS, data.retryAfterSeconds * 1000)
          : REFRESH_MS,
      refetchIntervalInBackground: true,
      // A screen keeps what it showed when a refresh fails ("Paused at ...").
      keepOnError: true,
    },
  );

  if (token === null) {
    return (
      <WallMessage
        title="Wall link incomplete"
        detail="This wall link is missing part of its address. Copy the full link again from Settings > Wall links."
      >
        {/* Plain anchors: this page also renders outside the signed-in shell. */}
        <p className="flex flex-wrap justify-center gap-4 text-base">
          <a href="/?kiosk" className={standaloneLinkClass}>
            Open the wall for my systems
          </a>
          <a
            href={resolveRoute(triageRoutes.routes.wallLinks)}
            className={standaloneLinkClass}
          >
            Manage wall links
          </a>
        </p>
      </WallMessage>
    );
  }
  if (query.state === "denied") {
    // Anonymous holds the public wall rule by default; an admin can revoke it
    // to switch every wall link off at once.
    return (
      <WallMessage
        title="Wall links are switched off"
        detail="This server does not show walls shared by link right now. Ask the person who shared it."
      />
    );
  }
  if (query.state === "error") {
    return (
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
  const data = query.data;
  if (data.state === "unavailable") {
    return (
      <WallMessage
        title="Wall link unavailable"
        detail="This wall link does not exist, was revoked or has expired. Ask the person who shared it for a new one."
      />
    );
  }
  if (data.state === "scope_removed") {
    return (
      <WallMessage
        title="Environment deleted"
        detail="This wall link is limited to an environment that no longer exists, so it cannot show a status. Ask the person who shared it for a new link."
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
  const pausedAt = wallPausedAt({ lastUpdatedAt, refreshMs: REFRESH_MS, now });
  if (data.state === "view") {
    // A non-Home view (a dashboard) is drawn by the plugin that owns it.
    const extension = viewExtensions.find(
      (entry) => entry.metadata.viewId === data.view.view,
    );
    if (!extension) {
      return (
        <WallMessage
          title="Wall view unavailable"
          detail="This wall link shows a view this server cannot draw."
        />
      );
    }
    return (
      <WallViewExtension
        extension={extension}
        view={data.view}
        lastUpdatedAt={lastUpdatedAt}
        pausedAt={pausedAt}
      />
    );
  }
  return (
    <WallView
      snapshot={data.snapshot}
      lastUpdatedAt={lastUpdatedAt}
      pausedAt={pausedAt}
    />
  );
};

/**
 * The anonymous wall a wall link opens (`/triage/wall#<token>`): no sign-in,
 * no app chrome, forced dark (not persisted), larger on a wider screen. Everything shown comes from the
 * link's frozen scope through the server's public-safe snapshot.
 */
export const PublicWallPage: React.FC = () => {
  const zoomStyle = useWallZoomStyle();
  return (
    <ThemeProvider forcedTheme="dark">
      <div
        style={zoomStyle}
        className="min-h-[calc(100dvh/var(--wall-zoom,1))] bg-background p-4 font-sans text-foreground md:p-6"
      >
        <PublicWallBody />
      </div>
    </ThemeProvider>
  );
};
