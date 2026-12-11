import { usePluginClient } from "@checkstack/frontend-api";
import { GitOpsApi } from "@checkstack/gitops-common";

/**
 * Hook to check if a catalog entity is managed by GitOps.
 *
 * Returns provenance data and loading state so callers can
 * disable editing and show a lock banner.
 *
 * @param params.kind - Entity kind (e.g. "System", "Group")
 * @param params.entityId - Plugin-specific entity ID (e.g. catalog system UUID)
 */
export const useProvenanceLock = (params: {
  kind: string;
  entityId: string | undefined;
}) => {
  const gitopsClient = usePluginClient(GitOpsApi);

  // Gated: a caller without the provenance rule (a team-only user with no
  // role) would get a guaranteed 403 on every system / check / dependency
  // editor. Without the rule there is no lock to show; the backend still
  // refuses edits to a managed entity.
  const {
    data: provenance,
    isLoading: queryLoading,
    accessLoading,
  } = gitopsClient.getProvenance.useGatedQuery(
    { kind: params.kind, entityId: params.entityId ?? "" },
    { enabled: !!params.entityId },
  );
  // No entity yet (a create page): nothing to look up, so never "loading".
  const isLoading = !!params.entityId && (accessLoading || queryLoading);

  return {
    /** Whether this entity is managed by GitOps */
    isLocked: !!provenance && provenance.status === "synced",
    /** Full provenance data (or null) */
    provenance,
    /** Whether the provenance query (or its access verdict) is still loading */
    isLoading,
  };
};
