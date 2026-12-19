import React from "react";
import { Navigate, useLocation, useParams } from "react-router";
import {
  useFindabilityPageEvent,
  type RedirectRule,
} from "@checkstack/frontend-api";
import { redirectLocation } from "./legacy-redirect.logic";

/**
 * Element of a redirect route: replaces the old URL with its canonical one
 * (history `replace`, so Back does not bounce through the old URL). The query
 * string and hash are preserved.
 */
export function LegacyRedirectRoute({
  rule,
}: {
  rule: RedirectRule;
}): React.ReactElement {
  const params = useParams();
  const location = useLocation();
  // Counted by usage reporting (opt-in); a no-op without a subscriber.
  useFindabilityPageEvent("page.legacyRedirect");
  const to = redirectLocation({
    rule,
    params,
    search: location.search,
    hash: location.hash,
  });
  return <Navigate replace to={to} state={location.state} />;
}
