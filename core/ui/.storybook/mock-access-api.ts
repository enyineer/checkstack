import type { AccessApi } from "@checkstack/frontend-api";

/** Stories render as a signed-in admin: every gate and read is allowed. */
export const mockAccessApi: AccessApi = {
  useAccess: () => ({ loading: false, allowed: true }),
  useProcedureAccess: () => ({ loading: false, allowed: true, viaGlobalRule: true }),
  useSurfaceAccess: () => ({ loading: false, allowed: true }),
  useCanAccessType: () => ({ loading: false, allowed: true }),
  useGateAccess: () => ({ loading: false, allowed: true }),
  useGatePrincipal: () => ({
    loading: false,
    principal: {
      isAuthenticated: true,
      accessRules: ["*"],
      isInAnyTeam: true,
      managesAnyTeam: true,
      manageableTypes: new Set<string>(),
    },
  }),
  useUsableAccess: () => ({ loading: false, allowed: true }),
  useResourceAccess: () => ({
    loading: false,
    hasGlobal: true,
    canAccess: () => true,
  }),
  useIsAuthenticated: () => ({ loading: false, isAuthenticated: true }),
};
