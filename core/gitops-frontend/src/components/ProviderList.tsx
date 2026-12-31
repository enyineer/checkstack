import { useNavigate } from "react-router";
import { formatDuration, resolveRoute, doneText } from "@checkstack/common";
import {
  accessApiRef,
  readyData,
  useApi,
  usePluginClient,
} from "@checkstack/frontend-api";
import {
  GitOpsApi,
  gitopsContract,
  gitopsRoutes,
  pluginMetadata as gitopsPluginMetadata,
  providerDisplayName,
} from "@checkstack/gitops-common";
import { Tip } from "@checkstack/tips-frontend";
import {
  Badge,
  Button,
  DataTable,
  EmptyState,
  QueryErrorState,
  useConfirm,
  LoadingSkeleton,
  timeColumn,
  usePageCreateAction,
  type ListColumns,
} from "@checkstack/ui";
import { GitBranch, Plus, RefreshCw } from "lucide-react";
import { ProviderTypeIcon } from "./ProviderTypeIcon";
import { deletionPolicyLabel } from "./gitopsDisplay.logic";
import { classifySyncHealth } from "./providerSyncHealth.logic";

export const ProviderList = () => {
  const client = usePluginClient(GitOpsApi);
  const accessApi = useApi(accessApiRef);

  const { allowed: canManage } = accessApi.useProcedureAccess(
    gitopsContract.createProvider,
  );

  // The editor is a page of its own (Settings > GitOps > New provider /
  // the provider), not a dialog.
  const navigate = useNavigate();
  const openCreate = () => void navigate(resolveRoute(gitopsRoutes.routes.providerCreate));
  const openEdit = (providerId: string) =>
    void navigate(resolveRoute(gitopsRoutes.routes.providerEdit, { providerId }));
  const confirm = useConfirm();

  const providersRead = client.listProviders.useGatedQuery({});
  // Ready data only: the error / denied states render before the empty state.
  const providers = readyData(providersRead);

  const deleteMutation = client.deleteProvider.useMutation({
    toast: { ok: doneText({ thing: "Provider", done: "deleted" }), fail: "Could not delete the provider" },
  });
  const requestDelete = async (provider: { id: string; name: string }) => {
    const confirmed = await confirm.confirmDelete({
      type: "provider",
      name: provider.name,
      loses: "Its items stay, but are no longer updated from Git. You can edit them here again. A new provider for the same repository updates them again.",
    });
    if (confirmed) deleteMutation.mutate({ id: provider.id });
  };

  // Gate-fused: "sync now" is the operate level, so a responder can sync a
  // provider they cannot edit.
  const syncMutation = client.triggerSync.useGatedMutation({
    toast: { ok: "Sync started.", fail: "Could not start the sync" },
  });

  const providerRows = (providers ?? []).map((provider) => ({
    provider,
    health: classifySyncHealth({
      lastSyncAt: provider.lastSyncAt,
      lastSyncError: provider.lastSyncError,
    }),
  }));

  type ProviderRow = (typeof providerRows)[number];

  const canSync = syncMutation.allowed;

  // Sync (operate) and edit/delete (manage) each stay on their own gate: a
  // responder can sync a provider they cannot edit.
  const columns: ListColumns<ProviderRow> = {
    status: {
      id: "syncHealth",
      value: ({ health }) => ({ status: health.status, word: health.label }),
      sortValue: ({ health }) => health.label,
      width: "9rem",
    },
    name: {
      id: "provider",
      text: ({ provider }) => providerDisplayName(provider).name,
      badge: ({ provider }) => <ProviderTypeIcon icon={provider.typeIcon} />,
      description: ({ provider }) => {
        const { secondary } = providerDisplayName(provider);
        return (
          <>
            {secondary}
            {provider.lastSyncError && (
              <span className="block truncate text-status-down-text">
                {provider.lastSyncError}
              </span>
            )}
          </>
        );
      },
    },
    facts: [
      {
        id: "path",
        header: "Files",
        priority: "low",
        card: true,
        width: "12rem",
        searchValue: ({ provider }) => `${provider.target} ${provider.pathPattern}`,
        cell: ({ provider }) => (
          <span className="truncate text-muted-foreground">{provider.pathPattern}</span>
        ),
      },
      {
        id: "interval",
        header: "Syncs",
        priority: "low",
        card: false,
        width: "8rem",
        sortValue: ({ provider }) => provider.syncInterval,
        cell: ({ provider }) => (
          <span className="tabular-nums text-muted-foreground">
            Every {formatDuration({ ms: provider.syncInterval * 1000 })}
          </span>
        ),
      },
      {
        id: "deletionPolicy",
        header: "Deletion policy",
        priority: "medium",
        card: true,
        width: "11.5rem",
        cell: ({ provider }) => (
          <Badge variant={provider.deletionPolicy === "auto" ? "destructive" : "outline"}>
            {deletionPolicyLabel({ policy: provider.deletionPolicy })}
          </Badge>
        ),
      },
      timeColumn<ProviderRow>({
        id: "lastSync",
        header: "Last sync",
        value: ({ provider }) => provider.lastSyncAt,
      }),
    ],
    actions: ({ provider }) => {
      if (!canSync && !canManage) return;
      const sync = {
        label: "Sync now",
        icon: RefreshCw,
        onClick: () => syncMutation.mutate({ providerId: provider.id }),
      } as const;
      if (!canManage) return { primary: sync };
      return {
        primary: { kind: "edit", onClick: () => openEdit(provider.id) },
        more: [
          ...(canSync ? [sync] : []),
          {
            kind: "delete",
            onClick: () =>
              void requestDelete({
                id: provider.id,
                name: providerDisplayName(provider).name,
              }),
          },
        ],
      };
    },
  };

  // In the page header, next to the title; while there is no provider the empty
  // state holds the only button.
  usePageCreateAction(
    canManage && (
      <Tip
        plugin={gitopsPluginMetadata}
        id="providers.create"
        gate={{ procedure: gitopsContract.createProvider }}
        title="Manage Checkstack from Git"
        description="Connect a GitHub or GitLab repository and Checkstack keeps your systems, groups and health checks in sync with the files in it. Changes are reviewed as pull requests, and the history lives in Git."
        side="bottom"
        align="end"
      >
        <Button onClick={openCreate}>
          <Plus className="w-4 h-4 mr-2" />
          New provider
        </Button>
      </Tip>
    ),
  );

  if (providersRead.state === "error") {
    return (
      <QueryErrorState
        error={providersRead.error}
        resource="providers"
        onRetry={() => void providersRead.refetch()}
      />
    );
  }
  if (providersRead.state === "denied") return null;
  if (providers === undefined) {
    return <LoadingSkeleton kind="table" />;
  }
  if (providers.length === 0) {
    return (
      <EmptyState
        embedded
        icon={<GitBranch className="size-10" />}
        title="Manage Checkstack from a Git repository"
        description="Keep your systems, groups and health checks in files in Git. Checkstack applies every change you push, and you review changes like any other code."
        steps={[
          "Connect GitHub or GitLab with a read-only token.",
          "Pick the folder that holds your Checkstack files.",
          "Push a change. Checkstack applies it and shows where each item came from.",
        ]}
        actions={
          canManage ? (
            <Button onClick={openCreate}>
              <Plus className="w-4 h-4 mr-2" />
              New provider
            </Button>
          ) : undefined
        }
        ownsCreateAction
      />
    );
  }
  return (
    <DataTable
      surface={false}
      noun={{ singular: "provider", plural: "providers" }}
      data={providerRows}
      columns={columns}
      getRowId={({ provider }) => provider.id}
      defaultSort={{ columnId: "provider", direction: "asc" }}
    />
  );
};
