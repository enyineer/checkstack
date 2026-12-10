import { useMemo } from "react";
import type { GatePrincipal } from "@checkstack/common";
import { useAccessRules } from "./useAccessRules";
import { useManageableTypes } from "./useManageableTypes";

/**
 * The caller facts every `Gate` is evaluated against: ONE access-rules query
 * and ONE manageable-types query, shared by the route guard, the sidebar, the
 * settings shell and the palette (React Query dedupes them). The principal is
 * referentially stable between changes, so it is safe in memo dependencies.
 *
 * `loading` is true while a fact that could still ADD access is outstanding
 * (rules, or the team-grant types of a signed-in caller). Gates never deny by
 * negation, so a gate already satisfied is final even while loading.
 */
export const useGatePrincipal = (): {
  loading: boolean;
  principal: GatePrincipal;
} => {
  const { accessRules, isAuthenticated, isInAnyTeam, managesAnyTeam, loading } =
    useAccessRules();
  const { types, loading: typesLoading } = useManageableTypes();
  const principal = useMemo<GatePrincipal>(
    () => ({
      isAuthenticated,
      accessRules,
      isInAnyTeam,
      managesAnyTeam,
      manageableTypes: new Set(types),
    }),
    [accessRules, isAuthenticated, isInAnyTeam, managesAnyTeam, types],
  );
  return {
    loading: loading || (isAuthenticated && typesLoading),
    principal,
  };
};
