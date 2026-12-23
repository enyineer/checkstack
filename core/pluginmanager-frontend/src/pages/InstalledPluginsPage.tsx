import React, { useState } from "react";
import { Link } from "react-router";
import { Puzzle, Trash, Plus, History } from "lucide-react";
import {
  SettingsPageLayout,
  SettingsSection,
  Button,
  EmptyState,
  DataTable,
  type DataTableColumn,
  RowActions,
  RowAction,
  Checkbox,
  Label,
  actionWording,
  ConfirmationModal,
  LoadingSpinner,
  QueryBoundary,
  NoValue,
} from "@checkstack/ui";
import {
  type GatedRead,
  readyData,
  usePluginClient,
  accessApiRef,
  useApi,
  wrapInSuspense,
} from "@checkstack/frontend-api";
import { countLabel, resolveRoute, loadErrorText } from "@checkstack/common";
import {
  PluginManagerApi,
  pluginManagerAccess,
  pluginManagerRoutes,
  pluginMetadata as pluginManagerMetadata,
  groupPackagesByFeature,
  pluginIdFromPackageName,
  type InstalledPlugin,
  type PluginFeature,
} from "@checkstack/pluginmanager-common";
import { Tip } from "@checkstack/tips-frontend";
import {
  anyAction,
  isInstalledByYou,
  originOf,
  removablePackage,
} from "../components/pluginDisplay.logic";
import { FeatureName } from "../components/FeatureName";
import { PluginStatusPill } from "../components/PluginStatusPill";
import { pluginManagerContract } from "@checkstack/pluginmanager-common";
import { initialUninstallChoices } from "../components/uninstallChoices.logic";

const InstalledPluginsPageContent: React.FC = () => {
  const client = usePluginClient(PluginManagerApi);
  const accessApi = useApi(accessApiRef);

  const view = accessApi.useAccess(pluginManagerAccess.view);
  const manageAccess = accessApi.useAccess(pluginManagerAccess.manage);

  const pluginsRead = client.list.useGatedQuery();
  const loadedPlugins = readyData(pluginsRead)?.plugins;
  const pluginIds = React.useMemo(
    () => [
      ...new Set(
        (loadedPlugins ?? []).map((p) => pluginIdFromPackageName({ name: p.name })),
      ),
    ],
    [loadedPlugins],
  );
  // false-all-clear-safe: titles only decorate rows; the page's own empty state is driven by `pluginsRead`, which is error-handled below.
  const titlesRead = client.getPluginTitles.useGatedQuery(
    { pluginIds },
    { enabled: pluginIds.length > 0 },
  );
  const titles = readyData(titlesRead)?.titles;
  const features = React.useMemo(
    () => groupPackagesByFeature({ packages: loadedPlugins ?? [], titles: titles ?? {} }),
    [loadedPlugins, titles],
  );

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

  const previewRead = client.previewUninstall.useGatedQuery(
    { pluginName: target?.name ?? "" },
    { enabled: !!target },
  );

  const uninstallWording = actionWording({
    action: "uninstall",
    type: "plugin",
    name: target?.name ?? "this plugin",
    effect: "",
  });
  const uninstallMutation = client.uninstall.useMutation({
    toast: { ok: ({ uninstalledPackages }) => `Uninstalled ${uninstalledPackages.length} package${
          uninstalledPackages.length === 1 ? "" : "s"
        }.`, fail: "Could not uninstall the plugin" },
    onSuccess: () => {
      setTarget(undefined);
    },
  });

  const installPath = resolveRoute(pluginManagerRoutes.routes.install);
  const eventsPath = resolveRoute(pluginManagerRoutes.routes.events);

  // "Events" is a plain header action. "Install plugin" is the structural
  // `createAction`: the empty plugin list carries its own copy
  // (`ownsCreateAction`), so the header one is hidden while it shows.
  const headerActions = (
    <Button asChild variant="ghost">
      <Link to={eventsPath}>
        <History className="w-4 h-4 mr-2" />
        Events
      </Link>
    </Button>
  );
  const installAction = manageAccess.allowed ? (
    <Tip
      plugin={pluginManagerMetadata}
      id="install"
      gate={{ procedure: pluginManagerContract.install }}
      title="Extend Checkstack at runtime"
      description="Plugins add new health-check protocols, notification channels, integrations, even auth backends, without rebuilding the platform. Install one from npm, a GitHub release, or upload a tarball directly."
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
  ) : undefined;

  if (view.loading) {
    return (
      <SettingsPageLayout
        width="table"
        title="Plugins"
        actions={headerActions}
        createAction={installAction}
        loading
        allowed={view.allowed}
      >
        <div />
      </SettingsPageLayout>
    );
  }

  const columns: DataTableColumn<PluginFeature<InstalledPlugin>>[] = [
    {
      id: "name",
      header: "Name",
      sortValue: (f) => f.title,
      searchValue: (f) => f.title,
      cell: (f) => <FeatureName feature={f} />,
    },
    {
      id: "version",
      header: "Version",
      sortValue: (f) => f.version,
      searchValue: (f) => f.version,
      cell: (f) => (
        <span className="text-xs text-muted-foreground tabular-nums">
          {f.version ? `v${f.version}` : <NoValue />}
        </span>
      ),
    },
    {
      id: "status",
      header: "Origin",
      sortValue: (f) => originOf(f),
      cell: (f) => <PluginStatusPill isUninstallable={isInstalledByYou(f)} />,
    },
    ...(anyAction(features)
      ? [
          {
            id: "actions",
            header: "Actions",
            headClassName: "text-right",
            cellClassName: "text-right",
            cell: (f: PluginFeature<InstalledPlugin>) => {
              const removable = removablePackage(f);
              return removable && manageAccess.allowed ? (
                <RowActions>
                  <RowAction
                    icon={Trash}
                    tone="danger"
                    label={`Uninstall ${f.title}`}
                    onClick={() => openUninstall(removable)}
                  />
                </RowActions>
              ) : null;
            },
          } satisfies DataTableColumn<PluginFeature<InstalledPlugin>>,
        ]
      : []),
  ];

  return (
    <SettingsPageLayout
      width="table"
      title="Plugins"
      actions={headerActions}
      createAction={installAction}
      allowed={view.allowed}
      loading={false}
    >
      <SettingsSection
        id="installed"
        title="Installed plugins"
        description="What is running on this Checkstack instance. Plugins you installed can be removed here. Built-in ones are part of the release."
      >
        <QueryBoundary
          query={pluginsRead}
          resource="plugins"
          loading={
            <div className="flex justify-center py-8">
              <LoadingSpinner />
            </div>
          }
          isEmpty={(data) => data.plugins.length === 0}
          empty={
          <EmptyState
            icon={<Puzzle className="size-10" />}
            title="No plugins discovered yet"
            description="Almost everything in Checkstack is a plugin: health-check protocols, notification channels, integrations, even auth backends. New ones can be installed at runtime from npm, a GitHub release, or a tarball you upload."
            steps={[
              "Click “Install plugin” to add a runtime plugin (e.g. a custom notification channel).",
              "Drop in a tarball, paste an npm package name, or point at a GitHub release.",
              "Bundled platform plugins always show up here too - they're read-only and managed by the Checkstack release.",
            ]}
            actions={
              manageAccess.allowed ? (
                <Button asChild>
                  <Link to={installPath}>
                    <Plus className="w-4 h-4 mr-2" />
                    Install plugin
                  </Link>
                </Button>
              ) : undefined
            }
            ownsCreateAction
          />
          }
        >
          {() => (
          <DataTable
            noun={{ singular: "plugin", plural: "plugins" }}
            data={features}
            columns={columns}
            getRowId={(f) => f.pluginId}
            defaultSort={{ columnId: "name", direction: "asc" }}
            searchPlaceholder="Search plugins..."
            // Inside the opaque SettingsSection: no second panel surface.
            surface={false}
            renderMobileCard={(f) => {
              const removable = removablePackage(f);
              return (
                <div className="flex flex-col rounded-lg border border-border bg-card p-[var(--d-pad)]">
                  <div className="flex items-start justify-between gap-2">
                    <FeatureName feature={f} />
                    <PluginStatusPill isUninstallable={isInstalledByYou(f)} />
                  </div>
                  {removable && manageAccess.allowed && (
                    <div className="mt-3 border-t border-border pt-3">
                      <RowActions>
                        <RowAction
                          icon={Trash}
                          tone="danger"
                          label={`Uninstall ${f.title}`}
                          onClick={() => openUninstall(removable)}
                        />
                      </RowActions>
                    </div>
                  )}
                </div>
              );
            }}
          />
          )}
        </QueryBoundary>
      </SettingsSection>

      <ConfirmationModal
        open={!!target}
        onOpenChange={() => setTarget(undefined)}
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
        title={uninstallWording.title}
        confirmPhrase={target?.name ?? ""}
        confirmLabel={uninstallWording.button}
        pendingLabel={uninstallWording.running}
        tone="danger"
        pending={uninstallMutation.isPending}
        description={
          target ? (
            <UninstallDescription
              target={target}
              preview={previewRead}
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
  /** The uninstall preview; a failed read says so instead of omitting it. */
  preview: GatedRead<{
    siblings: string[];
    dependents: string[];
    schemasToDrop: string[];
    schemasKept: Array<{ schema: string; ownedBy?: string }>;
    pluginConfigCount: number;
  }>;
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
      instance. Its data is kept unless you choose to delete it below, so
      installing the plugin again brings it back.
    </p>
    {preview.state === "error" ? (
      <p className="text-status-degraded-text">
        {loadErrorText({ thing: "the uninstall preview" })} Bundle siblings and
        dependent plugins are not listed.{" "}
        <Button
          variant="link"
          size="inline"
          onClick={() => void preview.refetch()}
        >
          Retry
        </Button>
      </p>
    ) : undefined}
    {preview.state === "ready" ? (
      <ul className="list-disc pl-5 space-y-1 text-muted-foreground">
        {preview.data.siblings.length > 1 ? (
          <li>
            Bundle siblings will also be uninstalled:{" "}
            <code>{preview.data.siblings.join(", ")}</code>
          </li>
        ) : undefined}
        {preview.data.dependents.length > 0 ? (
          <li className="text-status-degraded-text">
            Dependent plugins:{" "}
            <code>{preview.data.dependents.join(", ")}</code> - enable cascade
            below to remove them too.
          </li>
        ) : undefined}
        {preview.data.schemasKept.map(({ schema, ownedBy }) => (
          <li key={schema}>
            The database schema <code>{schema}</code> stays in any case: it
            belongs to {ownedBy ? <code>{ownedBy}</code> : "a built-in plugin"}.
          </li>
        ))}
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
          Delete the plugin&apos;s database tables
          {preview.state === "ready" && preview.data.schemasToDrop.length > 0
            ? ` (schema ${preview.data.schemasToDrop.join(", ")})`
            : ""}
          . This cannot be undone.
        </Label>
      </div>
      <div className="flex items-center gap-2">
        <Checkbox
          id="del-configs"
          checked={deleteConfigs}
          onCheckedChange={setDeleteConfigs}
        />
        <Label htmlFor="del-configs">
          Delete the plugin&apos;s settings
          {preview.state === "ready"
            ? ` (${countLabel({ count: preview.data.pluginConfigCount, singular: "saved entry", plural: "saved entries" })})`
            : ""}
          . This cannot be undone.
        </Label>
      </div>
      {preview.state === "ready" && preview.data.dependents.length > 0 ? (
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
