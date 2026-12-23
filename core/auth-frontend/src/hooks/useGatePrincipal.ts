import { useMemo } from "react";
import type { GatePrincipal } from "@checkstack/common";
import { useAccessRules } from "./useAccessRules";
import { useTeamGrants } from "./useTeamGrants";

/**
 * The caller facts every `Gate` is evaluated against: ONE access-rules query
 * and ONE team-grants query, shared by the route guard, the sidebar, the
 * settings shell and the palette (React Query dedupes them). The principal is
 * referentially stable between changes, so it is safe in memo dependencies.
 *
 * `loading` is true while a fact that could still ADD access is outstanding
 * (rules, or the team grants of a signed-in caller). Gates never deny by
 * negation, so a gate already satisfied is final even while loading.
 */
export const useGatePrincipal = (): {
  loading: boolean;
  principal: GatePrincipal;
} => {
  const { accessRules, isAuthenticated, isInAnyTeam, managesAnyTeam, loading } =
    useAccessRules();
  const { grants, loading: grantsLoading } = useTeamGrants({
    enabled: isAuthenticated,
  });
  const principal = useMemo<GatePrincipal>(
    () => ({
      isAuthenticated,
      accessRules,
      isInAnyTeam,
      managesAnyTeam,
      teamGrants: grants,
    }),
    [accessRules, isAuthenticated, isInAnyTeam, managesAnyTeam, grants],
  );
  return {
    loading: loading || (isAuthenticated && grantsLoading),
    principal,
  };
};
