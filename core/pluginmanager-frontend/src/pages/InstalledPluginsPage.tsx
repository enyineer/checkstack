import React, { useState } from "react";
import { Link } from "react-router";
import { Puzzle, Plus, History } from "lucide-react";
import {
  SettingsPageLayout,
  Button,
  EmptyState,
  DataTable,
  Disclosure,
  type ListColumns,
  QueryBoundary,
  NoValue,
} from "@checkstack/ui";
import {
  readyData,
  usePluginClient,
  accessApiRef,
  useApi,
  wrapInSuspense,
} from "@checkstack/frontend-api";
import { resolveRoute } from "@checkstack/common";
import {
  PluginManagerApi,
  pluginManagerAccess,
  pluginManagerContract,
  pluginManagerRoutes,
  pluginMetadata as pluginManagerMetadata,
  groupPackagesByFeature,
  versionText,
  type InstalledPlugin,
  type PluginFeature,
} from "@checkstack/pluginmanager-common";
import { Tip } from "@checkstack/tips-frontend";
import { pluginStatus, removablePackage } from "../components/pluginDisplay.logic";
import { PluginDetails } from "../components/PluginDetails";
import { UninstallDialog } from "../components/UninstallDialog";
import { usePluginTitles } from "../components/usePluginTitles";

type Feature = PluginFeature<InstalledPlugin>;

const VERSION_FACT = {
  id: "version",
  header: "Version",
  priority: "medium",
  card: true,
  width: "8rem",
  sortValue: (f: Feature) => f.version,
  searchValue: (f: Feature) => f.version ?? "",
  cell: (f: Feature) => (
    <span className="tabular-nums text-muted-foreground">
      {versionText({ version: f.version }) ?? <NoValue />}
    </span>
  ),
} as const;

const DETAILS_FACT = {
  id: "details",
  header: "Details",
  priority: "low",
  card: true,
  width: "24rem",
  cell: (f: Feature) => <PluginDetails feature={f} />,
} as const;

const BUILT_IN_COLUMNS: ListColumns<Feature> = {
  name: { text: (f) => f.title },
  facts: [VERSION_FACT, DETAILS_FACT],
};

const InstalledPluginsPageContent: React.FC = () => {
  const client = usePluginClient(PluginManagerApi);
  const accessApi = useApi(accessApiRef);

  const view = accessApi.useAccess(pluginManagerAccess.view);
  const manageAccess = accessApi.useAccess(pluginManagerAccess.manage);

  const pluginsRead = client.list.useGatedQuery();
  const loaded = readyData(pluginsRead);
  const titles = usePluginTitles({ plugins: loaded?.plugins });
  const features = React.useMemo(
    () =>
      groupPackagesByFeature({
        packages: loaded?.plugins ?? [],
        titles,
        releaseVersion: loaded?.releaseVersion,
      }),
    [loaded, titles],
  );
  const installed = features.filter(({ installedByYou }) => installedByYou);
  const builtIn = features.filter(({ installedByYou }) => !installedByYou);

  const [uninstalling, setUninstalling] = useState<
    { packageName: string; title: string } | undefined
  >();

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
  const installButton = (
    <Button asChild>
      <Link to={installPath}>
        <Plus className="w-4 h-4 mr-2" />
        Install plugin
      </Link>
    </Button>
  );
  const installAction = manageAccess.allowed ? (
    <Tip
      plugin={pluginManagerMetadata}
      id="install"
      gate={{ procedure: pluginManagerContract.install }}
      title="Extend Checkstack"
      description="Plugins add check types, notification channels, connections and ways to sign in. Install one from npm, a GitHub release or a file. No restart is needed."
      side="bottom"
      align="end"
    >
      {installButton}
    </Tip>
  ) : undefined;

  const installedColumns: ListColumns<Feature> = {
    name: { text: (f) => f.title },
    status: {
      sortValue: (f) => pluginStatus(f).word,
      value: (f) => pluginStatus(f),
    },
    facts: [VERSION_FACT, DETAILS_FACT],
    actions: (f) => {
      const removable = removablePackage(f);
      return removable && manageAccess.allowed
        ? {
            primary: {
              kind: "uninstall",
              onClick: () =>
                setUninstalling({ packageName: removable.name, title: f.title }),
            },
          }
        : undefined;
    },
  };

  return (
    <SettingsPageLayout
      width="table"
      title="Plugins"
      description="The plugins you installed, and the ones that are part of Checkstack."
      actions={headerActions}
      createAction={installAction}
      allowed={view.allowed}
      loading={view.loading}
    >
      <div id="section-installed" className="scroll-mt-4">
        <QueryBoundary query={pluginsRead} resource="plugins" kind="table">
          {() => (
            <div className="space-y-6">
              {installed.length === 0 ? (
                <EmptyState
                  icon={<Puzzle className="size-10" />}
                  title="No plugins installed yet"
                  description="Plugins add check types, notification channels, connections and ways to sign in. Install one from npm, a GitHub release or a file."
                  actions={manageAccess.allowed ? installButton : undefined}
                  ownsCreateAction
                />
              ) : (
                <DataTable
                  noun={{ singular: "plugin", plural: "plugins" }}
                  data={installed}
                  columns={installedColumns}
                  getRowId={(f) => f.pluginId}
                  defaultSort={{ columnId: "name", direction: "asc" }}
                />
              )}
              {builtIn.length > 0 ? (
                <Disclosure
                  label={`Built-in plugins (${builtIn.length})`}
                  summary="Part of Checkstack, updated with it"
                >
                  <div className="mt-3">
                    <DataTable
                      noun={{ singular: "built-in plugin", plural: "built-in plugins" }}
                      data={builtIn}
                      columns={BUILT_IN_COLUMNS}
                      getRowId={(f) => f.pluginId}
                      defaultSort={{ columnId: "name", direction: "asc" }}
                    />
                  </div>
                </Disclosure>
              ) : undefined}
            </div>
          )}
        </QueryBoundary>
      </div>
      {uninstalling ? (
        <UninstallDialog
          key={uninstalling.packageName}
          {...uninstalling}
          onClose={() => setUninstalling(undefined)}
        />
      ) : undefined}
    </SettingsPageLayout>
  );
};

export const InstalledPluginsPage = wrapInSuspense(
  InstalledPluginsPageContent,
);
