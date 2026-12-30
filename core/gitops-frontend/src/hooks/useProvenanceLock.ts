import { readyData, usePluginClient } from "@checkstack/frontend-api";
import { GitOpsApi } from "@checkstack/gitops-common";

/**
 * Hook to check if a catalog entity is managed by GitOps.
 *
 * Returns provenance data and loading state so callers can
 * disable editing and show a lock banner.
 *
 * @param params.namespace - Namespace of the kind; Checkstack's when left out
 * @param params.kind - Entity kind (e.g. "System", "Group")
 * @param params.entityId - Plugin-specific entity ID (e.g. catalog system UUID)
 */
export const useProvenanceLock = (params: {
  namespace?: string;
  kind: string;
  entityId: string | undefined;
}) => {
  const gitopsClient = usePluginClient(GitOpsApi);

  // Gated: a caller without the provenance rule (a team-only user with no
  // role) would get a guaranteed 403 on every system / check / dependency
  // editor. Without the rule there is no lock to show; the backend still
  // refuses edits to a managed entity.
  const read = gitopsClient.getProvenance.useGatedQuery(
    {
      namespace: params.namespace,
      kind: params.kind,
      entityId: params.entityId ?? "",
    },
    { enabled: !!params.entityId },
  );
  // A lock is only shown from a ready answer; a failed read shows no lock
  // (the backend still refuses edits to a managed entity).
  const provenance = readyData(read);
  // No entity yet (a create page): nothing to look up, so never "loading".
  const isLoading = !!params.entityId && read.state === "loading";

  return {
    /** Whether this entity is managed by GitOps */
    // Whatever the last sync did: the backend refuses edits as long as a
    // repository manages the object.
    isLocked: !!provenance,
    /** Full provenance data (or null) */
    provenance,
    /** Whether the provenance query (or its access verdict) is still loading */
    isLoading,
  };
};
