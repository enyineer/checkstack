import { CHANGES_SAVED } from "@checkstack/common";
import { readyData, usePluginClient } from "@checkstack/frontend-api";
import {
  type CachePluginDto,
  CacheApi,
} from "@checkstack/cache-common";
import {
  Alert,
  AlertContent,
  AlertDescription,
  AlertIcon,
  AlertTitle,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  ConnectionTestPanel,
  FactList,
  PluginConfigForm,
  SettingsSaveBar,
  Subheading,
  type Fact,
  useEditorForm,
} from "@checkstack/ui";
import {
  AlertTriangle,
  Info,
  HardDrive,
  Database,
  Zap,
  Boxes,
  Gauge,
  Timer,
  Hourglass,
} from "lucide-react";
import { cacheBackendWarning } from "./cacheBackendWarning.logic";

interface ReferenceRow {
  icon: React.ComponentType<{ className?: string }>;
  term: string;
  description: string;
}

/**
 * One reference row of the Cache usage card as a `FactList` fact: the term
 * (with its icon) as the label, its description as the value.
 */
const referenceFact = ({ icon: Icon, term, description }: ReferenceRow): Fact => ({
  label: (
    <span className="inline-flex items-center gap-2 text-sm font-medium text-foreground">
      <Icon className="h-4 w-4 text-muted-foreground" aria-hidden />
      {term}
    </span>
  ),
  value: <span className="text-xs text-muted-foreground">{description}</span>,
  key: term,
});

/**
 * Cache configuration tab component.
 *
 * Renders as a registered tab of its settings page.
 * Provides plugin selection and configuration form for the cache backend.
 */
export const CacheConfigTab = ({ canUpdate }: { canUpdate: boolean }) => {
  const cacheClient = usePluginClient(CacheApi);

  // Fetch plugins and configuration. gcTime: 0 so a stale cached value can't
  // race the one-shot seed below when this tab remounts.
  // `readyData`: the plugin picker's options only.
  const pluginsList = readyData(cacheClient.getPlugins.useGatedQuery());
  const editor = useEditorForm({
    useLoader: (options) =>
      cacheClient.getConfiguration.useGatedQuery(undefined, options),
    toForm: (loaded) => ({
      pluginId: loaded.pluginId,
      config: loaded.config as Record<string, unknown>,
    }),
    initial: { pluginId: "", config: {} as Record<string, unknown> },
  });
  const updateConfigMutation = cacheClient.updateConfiguration.useMutation({
    toast: {
      ok: CHANGES_SAVED,
      fail: "Could not save the cache configuration",
    },
  });
  const { pluginId: selectedPluginId, config } = editor.form;

  const handleSave = () => {
    if (!selectedPluginId) return;
    void editor.submit((form) => updateConfigMutation.mutateAsync(form));
  };

  const plugins: CachePluginDto[] = pluginsList ?? [];
  const selectedPlugin = plugins.find((plugin) => plugin.id === selectedPluginId);
  const warning = cacheBackendWarning({
    capabilities: selectedPlugin?.capabilities,
  });
  const testMutation = cacheClient.testConnection.useMutation();
  const onTest = () =>
    testMutation.mutateAsync({ pluginId: selectedPluginId, config });
  const unavailableReason =
    editor.data?.status === "unavailable"
      ? (editor.data.unavailableReason ??
        "The active cache backend is not installed.")
      : undefined;
  const isSaving = updateConfigMutation.isPending;
  const saveBlockedReason = canUpdate
    ? selectedPluginId
      ? undefined
      : "Select a cache plugin"
    : "You may view the cache configuration but not change it";

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>Cache configuration</CardTitle>
          <p className="text-sm text-muted-foreground">
            Select and configure the cache backend
          </p>
        </CardHeader>
        <CardContent className="space-y-6">
          {unavailableReason !== undefined && (
            <Alert tone="danger">
              <AlertIcon>
                <AlertTriangle className="h-5 w-5" />
              </AlertIcon>
              <AlertContent>
                <AlertTitle>Cache backend unavailable</AlertTitle>
                <AlertDescription>
                  {unavailableReason} Reads miss and writes are dropped until
                  you install the backend again or save another one below.
                </AlertDescription>
              </AlertContent>
            </Alert>
          )}

          {warning && (
            <Alert tone="warning">
              <AlertIcon>
                <AlertTriangle className="h-5 w-5" />
              </AlertIcon>
              <AlertContent>
                <AlertTitle>{warning.title}</AlertTitle>
                <AlertDescription>{warning.description}</AlertDescription>
              </AlertContent>
            </Alert>
          )}

          <PluginConfigForm
            label="Cache plugin"
            plugins={plugins}
            selectedPluginId={selectedPluginId}
            onPluginChange={(value) =>
              editor.setForm({ pluginId: value, config: {} })
            }
            config={config}
            onConfigChange={(next) => editor.patch({ config: next })}
            onDefaultsFilled={(fill) =>
              editor.fillDefaults((form) =>
                form.pluginId === selectedPluginId ? { ...form, config: fill(form.config) } : form,
              )
            }
            storedSecretFields={
              selectedPluginId === editor.data?.pluginId
                ? editor.data?.storedSecretFields
                : undefined
            }
            disabled={!canUpdate}
          />

          {selectedPluginId && (
            <ConnectionTestPanel
              onTest={onTest}
              resetKey={JSON.stringify({ selectedPluginId, config })}
              disabled={!canUpdate}
              idleHint="Check that Checkstack can reach the cache backend with these settings before you save."
            />
          )}
          <SettingsSaveBar
            dirty={editor.dirty}
            pending={isSaving}
            onSave={handleSave}
            onDiscard={editor.reset}
            blockedReason={saveBlockedReason}
          />
        </CardContent>
      </Card>

      {/* Info Card */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Info className="h-5 w-5" />
            Cache usage
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-6 md:grid-cols-2">
            <div className="space-y-3">
              <Subheading icon={<HardDrive />}>How cache is used</Subheading>
              <FactList
                layout="stacked"
                facts={[
                  referenceFact({
                    icon: Database,
                    term: "Anomaly detection",
                    description: "Stores computed baselines for metric comparison",
                  }),
                  referenceFact({
                    icon: Zap,
                    term: "Performance",
                    description: "Reduces repeated computations across health check runs",
                  }),
                  referenceFact({
                    icon: Boxes,
                    term: "Plugin data",
                    description: "Scoped key-value storage for plugin-specific state",
                  }),
                ]}
              />
            </div>

            <div className="space-y-3">
              <Subheading icon={<AlertTriangle />}>Configuration notes</Subheading>
              <FactList
                layout="stacked"
                facts={[
                  referenceFact({
                    icon: Gauge,
                    term: "Max entries",
                    description: "Limits memory usage; oldest entries are evicted first",
                  }),
                  referenceFact({
                    icon: Timer,
                    term: "Sweep interval",
                    description: "How often expired entries are cleaned up",
                  }),
                  referenceFact({
                    icon: Hourglass,
                    term: "TTL",
                    description: "Entries expire automatically when set with a time-to-live",
                  }),
                ]}
              />
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
};
