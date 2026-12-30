import {
  backoffMs,
  createRegisteredContext,
  getCachedRuntimeConfig,
  type AccessFailure,
} from "@checkstack/frontend-api";
import { useQueryClient } from "@tanstack/react-query";
import { userFacingError } from "@checkstack/common";
import React, { useContext, useEffect, useMemo, useRef } from "react";
import { getAuthClientLazy } from "./auth-client";
import { readSessionAnswer } from "./session-answer.logic";
import { takePendingAuthorization } from "./oauth-flow.logic";
import type { AuthSession } from "../api";

// =============================================================================
// SESSION CONTEXT
// =============================================================================

interface SessionContextValue {
  data: AuthSession | undefined;
  /** True until the server has said who is signed in. A failure keeps it true. */
  isPending: boolean;
  /** Set while the session cannot be asked for; the provider keeps trying. */
  failure: AccessFailure | undefined;
}

const SessionContext = createRegisteredContext<SessionContextValue>(
  "auth-frontend.SessionContext",
  {
  data: undefined,
  isPending: true,
  failure: undefined,
},
);

// =============================================================================
// PROVIDER
// =============================================================================

/** The longest wait between two tries to get the session. */
const MAX_SESSION_WAIT_MS = 30_000;
/** How often a refused read may make us ask again whether the session lives. */
const RECHECK_EVERY_MS = 10_000;

/**
 * SessionProvider fetches the session exactly once at the top of the tree
 * and distributes the result via React context.
 *
 * All consumers calling `authApi.useSession()` read from this context
 * instead of each independently fetching `/api/auth/get-session`.
 *
 * Only an ANSWER of the server signs somebody out (see `readSessionAnswer`).
 * While the request fails, the session stays `isPending` and the provider asks
 * again with growing waits. A read that is refused with a 401 makes it ask
 * again too, so an ended session leads to the sign-in at once.
 *
 * Must be placed inside RuntimeConfigProvider (needs baseUrl for the client)
 * and the query client's provider.
 */
export const SessionProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const { data, isPending, error, refetch } = getAuthClientLazy().useSession();
  const queryClient = useQueryClient();
  const answer = useMemo(
    () => readSessionAnswer({ data, isPending, error }),
    [data, isPending, error],
  );

  const attempt = useRef(0);
  // The failure stays known while the next try is on its way.
  const lastFailure = useRef<Error>(undefined);
  if (answer.kind === "failed") lastFailure.current = answer.error;
  if (answer.kind === "answered") lastFailure.current = undefined;
  const failure = lastFailure.current;

  useEffect(() => {
    if (answer.kind === "answered") attempt.current = 0;
    if (answer.kind !== "failed") return;
    const wait = Math.min(
      MAX_SESSION_WAIT_MS,
      backoffMs({ attempt: attempt.current, baseMs: 1000 }),
    );
    attempt.current += 1;
    const timer = setTimeout(() => void refetch(), wait);
    return () => clearTimeout(timer);
  }, [answer, refetch]);

  // Another tab may sign somebody else in. Nothing that was read for the user
  // before may stay on screen, access rules included, so every query starts
  // over. (Not a page load: this tab's own sign-in is navigating right then.)
  const userId =
    answer.kind === "answered" ? (answer.session?.user.id ?? "") : undefined;
  const previousUserId = useRef<string>(undefined);
  useEffect(() => {
    if (userId === undefined) return;
    const previous = previousUserId.current;
    previousUserId.current = userId;
    if (previous !== undefined && previous !== userId) void queryClient.resetQueries();
  }, [userId, queryClient]);

  // An AI tool's authorization interrupted by a sign-in that left the page.
  useEffect(() => {
    if (!userId) return;
    const url = takePendingAuthorization({
      storage: globalThis.sessionStorage,
      baseUrl: getCachedRuntimeConfig()?.baseUrl ?? "",
    });
    if (url) globalThis.location.href = url;
  }, [userId]);

  useEffect(() => {
    let checkedAt = 0;
    return queryClient.getQueryCache().subscribe((event) => {
      if (event.type !== "updated" || event.action.type !== "error") return;
      if (userFacingError({ error: event.action.error }).kind !== "signedOut") return;
      if (Date.now() - checkedAt < RECHECK_EVERY_MS) return;
      checkedAt = Date.now();
      void refetch({ query: { disableCookieCache: true } });
    });
  }, [queryClient, refetch]);

  const value = useMemo<SessionContextValue>(
    () => ({
      data: answer.kind === "answered" ? answer.session : undefined,
      isPending: answer.kind !== "answered",
      failure: failure && { error: failure, retry: () => void refetch() },
    }),
    [answer, failure, refetch],
  );

  return (
    <SessionContext.Provider value={value}>{children}</SessionContext.Provider>
  );
};

// =============================================================================
// HOOK
// =============================================================================

/**
 * Read session data from the SessionProvider context.
 *
 * This does NOT trigger a fetch — it reads the value provided by the
 * single SessionProvider at the top of the tree.
 *
 * @throws If called outside a SessionProvider
 */
export function useSessionContext(): SessionContextValue {
  return useContext(SessionContext);
}
