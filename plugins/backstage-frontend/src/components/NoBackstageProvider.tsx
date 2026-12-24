import React from "react";
import { useNavigate } from "react-router";
import { Plus } from "lucide-react";
import { resolveRoute } from "@checkstack/common";
import { accessApiRef, useApi } from "@checkstack/frontend-api";
import { BACKSTAGE_IMPORT_PROVIDER_TYPE_ID } from "@checkstack/backstage-common";
import { gitopsContract, gitopsRoutes, gitopsSettingsPage } from "@checkstack/gitops-common";
import { Button, EmptyState, SettingsLink } from "@checkstack/ui";

/** Where a Backstage provider is added: the GitOps editor with Backstage chosen. */
export const addBackstageProviderPath = (): string =>
  `${resolveRoute(gitopsRoutes.routes.providerCreate)}?${new URLSearchParams({
    type: BACKSTAGE_IMPORT_PROVIDER_TYPE_ID,
  }).toString()}`;

/**
 * The empty state of the Backstage pages: a button to connect Backstage for
 * whoever may do that, and who to ask for everybody else.
 */
export function NoBackstageProvider({
  title,
  description,
  embedded,
}: {
  title: string;
  description: string;
  embedded?: boolean;
}): React.ReactElement {
  const navigate = useNavigate();
  const accessApi = useApi(accessApiRef);
  const { allowed, loading } = accessApi.useProcedureAccess(gitopsContract.createProvider);
  return (
    <EmptyState
      embedded={embedded}
      title={title}
      description={description}
      reason={
        allowed || loading ? undefined : (
          <>
            Ask an administrator to add a Backstage provider in{" "}
            <SettingsLink page={gitopsSettingsPage} section="providers" />.
          </>
        )
      }
      actions={
        allowed ? (
          <Button onClick={() => void navigate(addBackstageProviderPath())}>
            <Plus className="mr-2 h-4 w-4" />
            Add a Backstage provider
          </Button>
        ) : undefined
      }
    />
  );
}
