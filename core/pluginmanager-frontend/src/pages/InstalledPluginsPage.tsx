import React, { useState } from "react";
import { Link } from "react-router";
import { Puzzle, Trash2, Plus, History } from "lucide-react";
import {
  SettingsPageLayout,
  SettingsSection,
  Button,
  EmptyState,
  ListEmptyState,
  DataTable,
  type DataTableColumn,
  RowActions,
  RowAction,
  Checkbox,
  Label,
  ConfirmationModal,
} from "@checkstack/ui";
import {
  usePluginClient,
  accessApiRef,
  useApi,
  wrapInSuspense,
} from "@checkstack/frontend-api";
import { resolveRoute } from "@checkstack/common";
import {
  PluginManagerApi,
  pluginManagerAccess,
  pluginManagerRoutes,
  pluginMetadata as pluginManagerMetadata,
  type InstalledPlugin,
} from "@checkstack/pluginmanager-common";
import { Tip } from "@checkstack/tips-frontend";
import {
  presentPluginSource,
  presentPluginStatus,
} from "../components/pluginDisplay.logic";
import { PluginStatusPill } from "../components/PluginStatusPill";
import { pluginManagerContract } from "@checkstack/pluginmanager-common";
import { initialUninstallChoices } from "../components/uninstallChoices.logic";

const InstalledPluginsPageContent: React.FC = () => {
  const client = usePluginClient(PluginManagerApi);
  const accessApi = useApi(accessApiRef);

  const view = accessApi.useAccess(pluginManagerAccess.view);
  const manageAccess = accessApi.useAccess(pluginManagerAccess.manage);

  const { data, isLoading } = client.list.useGatedQuery();

  const [target, setTarget] = useState<InstalledPlugin | undefined>();
  const [choices, setChoices] = useState(initialUninstallChoices);
  const { deleteSchema, deleteConfigs, cascade } = choices;
  const setDeleteSchema = (value: boolean) =>
    setChoices((prev) => ({ ...prev, deleteSchema: value }));
  const setDeleteConfigs = (value: boolean) =>
    setChoices((prev) => ({ ...prev, deleteConfigs: value }));
  const setCascade = (value: boolean) =>
    setChoices((prev) => ({ ...prev, cascade: value }));
  // Every dialog starts from the safe defaults (keep the data).
  const openUninstall = (plugin: InstalledPlugin) => {
    setChoices(initialUninstallChoices());
    setTarget(plugin);
  };

  const previewQuery = client.previewUninstall.useQuery(
    { pluginName: target?.name ?? "" },
    { enabled: !!target },
  );

  const uninstallMutation = client.uninstall.useMutation({
    toast: { ok: ({ uninstalledPackages }) => `Uninstalled ${uninstalledPackages.length} package${
          uninstalledPackages.length === 1 ? "" : "s"
        }`, fail: "Failed to uninstall plugin" },
    onSuccess: () => {
      setTarget(undefined);
    },
  });

  const installPath = resolveRoute(pluginManagerRoutes.routes.install);
  const eventsPath = resolveRoute(pluginManagerRoutes.routes.events);

  const headerActions = (
    <div className="flex gap-2">
      <Button asChild variant="ghost">
        <Link to={eventsPath}>
          <History className="w-4 h-4 mr-2" />
          Events
        </Link>
      </Button>
      {manageAccess.allowed && (
        <Tip
          plugin={pluginManagerMetadata}
          id="install"
          gate={{ procedure: pluginManagerContract.install }}
          title="Extend Checkstack at runtime"
          description="Plugins add new health-check protocols, notification channels, integrations, even auth backends - without rebuilding the platform. Install one from npm, a GitHub release, or upload a tarball directly."
          side="bottom"
          align="end"
        >
          <Button asChild>
            <Link to={installPath}>
              <Plus className="w-4 h-4 mr-2" />
              Install plugin
            </Link>
          </Button>
        </Tip>
      )}
    </div>
  );

  if (view.loading || isLoading) {
    return (
      <SettingsPageLayout
        title="Plugins"
        actions={headerActions}
        loading
        allowed={view.allowed}
      >
        <div />
      </SettingsPageLayout>
    );
  }

  const plugins = data?.plugins ?? [];

  const columns: DataTableColumn<InstalledPlugin>[] = [
    {
      id: "name",
      header: "Name",
      sortValue: (p) => p.name,
      searchValue: (p) => p.name,
      cell: (p) => (
        <span className="font-mono text-sm font-semibold text-foreground break-all">
          {p.name}
        </span>
      ),
    },
    {
      id: "version",
      header: "Version",
      sortValue: (p) => p.version,
      searchValue: (p) => p.version,
      cell: (p) => (
        <span className="font-mono text-xs text-muted-foreground tabular-nums">
          v{p.version || "—"}
        </span>
      ),
    },
    {
      id: "type",
      header: "Type",
      sortValue: (p) => p.type,
      searchValue: (p) => p.type,
      cell: (p) => (
        <span className="text-xs text-muted-foreground">{p.type}</span>
      ),
    },
    {
      id: "source",
      header: "Source",
      sortValue: (p) => presentPluginSource({ source: p.source }),
      searchValue: (p) => presentPluginSource({ source: p.source }),
      cell: (p) => (
        <span className="text-xs text-muted-foreground">
          {presentPluginSource({ source: p.source })}
        </span>
      ),
    },
    {
      id: "status",
      header: "Status",
      sortValue: (p) =>
        presentPluginStatus({ isUninstallable: p.isUninstallable }).label,
      cell: (p) => <PluginStatusPill isUninstallable={p.isUninstallable} />,
    },
    {
      id: "actions",
      header: "Actions",
      headClassName: "text-right",
      cellClassName: "text-right",
      cell: (p) =>
        p.isUninstallable && manageAccess.allowed ? (
          <RowActions>
            <RowAction
              icon={Trash2}
              tone="destructive"
              label={`Uninstall ${p.name}`}
              onClick={() => openUninstall(p)}
            />
          </RowActions>
        ) : null,
    },
  ];

  return (
    <SettingsPageLayout
      title="Plugins"
      actions={headerActions}
      allowed={view.allowed}
    >
      <SettingsSection
        id="installed"
        title="Installed plugins"
        description="Plugins running on this Checkstack instance. Runtime-installed plugins (npm, GitHub release, tarball upload) can be uninstalled here; bundled platform plugins are read-only."
      >
        {plugins.length === 0 ? (
          <EmptyState
            icon={<Puzzle className="size-10" />}
            title="No plugins discovered yet"
            description="Almost everything in Checkstack is a plugin - health-check protocols, notification channels, integrations, even auth backends. New ones can be installed at runtime from npm, a GitHub release, or a tarball you upload."
            steps={[
              "Click “Install plugin” to add a runtime plugin (e.g. a custom notification channel).",
              "Drop in a tarball, paste an npm package name, or point at a GitHub release.",
              "Bundled platform plugins always show up here too - they're read-only and managed by the Checkstack release.",
            ]}
            actions={
              <Button asChild>
                <Link to={installPath}>
                  <Plus className="w-4 h-4 mr-2" />
                  Install plugin
                </Link>
              </Button>
            }
          />
        ) : (
          <DataTable
            data={plugins}
            columns={columns}
            getRowId={(p) => p.name}
            defaultSort={{ columnId: "name", direction: "asc" }}
            searchPlaceholder="Search plugins..."
            // Inside the opaque SettingsSection: no second panel surface.
            surface={false}
            noResultsState={
              <ListEmptyState
                resource="plugins"
                description="No plugins match the current search."
              />
            }
            renderMobileCard={(p) => (
              <div className="flex flex-col rounded-lg border border-border bg-card p-[var(--d-pad)]">
                <div className="flex items-start justify-between gap-2">
                  <span className="font-mono text-sm font-semibold text-foreground break-all">
                    {p.name}
                  </span>
                  <PluginStatusPill isUninstallable={p.isUninstallable} />
                </div>
                <div className="mt-1 text-xs text-muted-foreground">
                  <span className="tabular-nums">v{p.version || "—"}</span>{" "}
                  &middot; {p.type} &middot;{" "}
                  {presentPluginSource({ source: p.source })}
                </div>
                {p.isUninstallable && manageAccess.allowed && (
                  <div className="mt-3 border-t border-border pt-3">
                    <RowActions>
                      <RowAction
                        icon={Trash2}
                        tone="destructive"
                        label={`Uninstall ${p.name}`}
                        onClick={() => openUninstall(p)}
                      />
                    </RowActions>
                  </div>
                )}
              </div>
            )}
          />
        )}
      </SettingsSection>

      <ConfirmationModal
        isOpen={!!target}
        onClose={() => setTarget(undefined)}
        onConfirm={() => {
          if (!target) return;
          uninstallMutation.mutate({
            pluginName: target.name,
            deleteSchema,
            deleteConfigs,
            cascade,
            confirm: target.name,
          });
        }}
        title={`Uninstall ${target?.name}`}
        confirmPhrase={target?.name ?? ""}
        confirmText="Uninstall"
        variant="danger"
        isLoading={uninstallMutation.isPending}
        message={
          target ? (
            <UninstallDescription
              target={target}
              preview={previewQuery.data}
              deleteSchema={deleteSchema}
              setDeleteSchema={setDeleteSchema}
              deleteConfigs={deleteConfigs}
              setDeleteConfigs={setDeleteConfigs}
              cascade={cascade}
              setCascade={setCascade}
            />
          ) : (
            ""
          )
        }
      />
    </SettingsPageLayout>
  );
};

const UninstallDescription: React.FC<{
  target: InstalledPlugin;
  preview:
    | {
        siblings: string[];
        dependents: string[];
        schemasToDrop: string[];
        pluginConfigCount: number;
      }
    | undefined;
  deleteSchema: boolean;
  setDeleteSchema: (v: boolean) => void;
  deleteConfigs: boolean;
  setDeleteConfigs: (v: boolean) => void;
  cascade: boolean;
  setCascade: (v: boolean) => void;
}> = ({
  target,
  preview,
  deleteSchema,
  setDeleteSchema,
  deleteConfigs,
  setDeleteConfigs,
  cascade,
  setCascade,
}) => (
  <>
    <p>
      Uninstalling <code>{target.name}</code> stops the plugin on every
      instance and deletes its data on this instance.
    </p>
    {preview ? (
      <ul className="list-disc pl-5 space-y-1 text-muted-foreground">
        {preview.siblings.length > 1 ? (
          <li>
            Bundle siblings will also be uninstalled:{" "}
            <code>{preview.siblings.join(", ")}</code>
          </li>
        ) : undefined}
        {preview.dependents.length > 0 ? (
          <li className="text-status-degraded-text">
            Dependent plugins:{" "}
            <code>{preview.dependents.join(", ")}</code> - enable cascade
            below to remove them too.
          </li>
        ) : undefined}
        <li>Will drop {preview.schemasToDrop.length} Postgres schema(s).</li>
        <li>Will delete {preview.pluginConfigCount} plugin_configs row(s).</li>
      </ul>
    ) : undefined}

    <div className="space-y-2 pt-2">
      <div className="flex items-center gap-2">
        <Checkbox
          id="del-schema"
          checked={deleteSchema}
          onCheckedChange={setDeleteSchema}
        />
        <Label htmlFor="del-schema">
          Drop Postgres schema(s) (destructive)
        </Label>
      </div>
      <div className="flex items-center gap-2">
        <Checkbox
          id="del-configs"
          checked={deleteConfigs}
          onCheckedChange={setDeleteConfigs}
        />
        <Label htmlFor="del-configs">
          Delete plugin configurations (destructive)
        </Label>
      </div>
      {preview && preview.dependents.length > 0 ? (
        <div className="flex items-center gap-2">
          <Checkbox
            id="cascade"
            checked={cascade}
            onCheckedChange={setCascade}
          />
          <Label htmlFor="cascade">Cascade - also uninstall dependents</Label>
        </div>
      ) : undefined}
    </div>
  </>
);

export const InstalledPluginsPage = wrapInSuspense(
  InstalledPluginsPageContent,
);
