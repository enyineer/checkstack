import React from "react";
import { LinksEditor, LoadingSpinner, QueryBoundary } from "@checkstack/ui";
import {
  usePluginClient,
  useApi,
  accessApiRef,
} from "@checkstack/frontend-api";
import {
  CatalogApi,
  catalogAccess,
  catalogResourceTypes,
} from "@checkstack/catalog-common";

interface Props {
  systemId: string;
}

/**
 * Catalog-specific wrapper around the shared {@link LinksEditor}. Owns the
 * RPC + cache wiring so callers (system editor dialog, detail page sidebar,
 * etc.) just drop in the systemId.
 */
export const SystemLinksEditor: React.FC<Props> = ({ systemId }) => {
  const catalogClient = usePluginClient(CatalogApi);
  const accessApi = useApi(accessApiRef);

  // Per-RESOURCE verdict (global rule OR a team grant on this system) - a
  // global-only `useAccess` here rendered the editor read-only for
  // team-scoped system managers.
  const { canAccess } = accessApi.useResourceAccess({
    accessRule: catalogAccess.system.manage,
    objectType: catalogResourceTypes.system,
    resourceIds: [systemId],
  });
  const canManage = canAccess(systemId);

  const linksRead = catalogClient.listSystemLinks.useGatedQuery({ systemId });

  const addMutation = catalogClient.addSystemLink.useMutation({
    toast: { fail: "Failed to add link" },
  });

  const updateMutation = catalogClient.updateSystemLink.useMutation({
    toast: { fail: "Failed to update link" },
  });

  const removeMutation = catalogClient.removeSystemLink.useMutation({
    toast: { fail: "Failed to remove link" },
  });

  // The editor's "no links" text renders only for a READY empty list; a
  // failed read shows the error instead.
  return (
    <QueryBoundary
      query={linksRead}
      resource="links"
      loading={
        <div className="flex justify-center py-4">
          <LoadingSpinner />
        </div>
      }
    >
      {(links) => (
    <LinksEditor
      // Hosted by the "Manage links" dialog, whose title names the surface.
      hideTitle
      description="Jira boards, ticket tools, dashboards, or any URL related to this system."
      links={links}
      canManage={canManage}
      busy={
        addMutation.isPending ||
        updateMutation.isPending ||
        removeMutation.isPending
      }
      onAdd={async ({ label, url }) => {
        await addMutation.mutateAsync({ systemId, label, url });
      }}
      onEdit={async ({ id, label, url }) => {
        await updateMutation.mutateAsync({ id, systemId, label, url });
      }}
      onRemove={async (link) => {
        await removeMutation.mutateAsync({ id: link.id, systemId });
      }}
    />
      )}
    </QueryBoundary>
  );
};
