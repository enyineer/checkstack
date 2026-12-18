import { readyData, usePluginClient } from "@checkstack/frontend-api";
import {
  type CachePluginDto,
  CacheApi,
} from "@checkstack/cache-common";
import {
  Button,
  Alert,
  AlertTitle,
  AlertDescription,
  Card,
  CardContent,
  CardFooter,
  CardHeader,
  CardTitle,
  ConnectionTestPanel,
  PluginConfigForm,
  useEditorForm,
} from "@checkstack/ui";
import {
  AlertTriangle,
  Save,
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

interface DefinitionRowProps {
  icon: React.ComponentType<{ className?: string }>;
  term: string;
  description: string;
}

/**
 * A single reference row in the Cache usage card: a leading icon chip, the term
 * as the emphasized line, and its description demoted beneath. Rendered inside a
 * `<dl>` with low-contrast dividers so the card reads as scannable reference.
 */
const DefinitionRow = ({ icon: Icon, term, description }: DefinitionRowProps) => (
  <div className="flex items-start gap-3 py-3 first:pt-0 last:pb-0">
    <span
      className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-surface-inset"
      aria-hidden
    >
      <Icon className="h-4 w-4 text-muted-foreground" />
    </span>
    <div className="min-w-0">
      <dt className="text-sm font-medium text-foreground">{term}</dt>
      <dd className="text-xs text-muted-foreground">{description}</dd>
    </div>
  </div>
);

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
      ok: "Cache configuration saved successfully!",
      fail: "Failed to save cache configuration",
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
            <Alert variant="error">
              <AlertTriangle className="h-5 w-5" />
              <div>
                <AlertTitle>Cache backend unavailable</AlertTitle>
                <AlertDescription>
                  {unavailableReason} Reads miss and writes are dropped until
                  you install the backend again or save another one below.
                </AlertDescription>
              </div>
            </Alert>
          )}

          {warning && (
            <Alert variant="warning">
              <AlertTriangle className="h-5 w-5" />
              <div>
                <AlertTitle>{warning.title}</AlertTitle>
                <AlertDescription>{warning.description}</AlertDescription>
              </div>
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
        </CardContent>
        <CardFooter className="flex justify-end gap-2">
          <Button onClick={handleSave} disabled={!canUpdate || isSaving}>
            <Save className="mr-2 h-4 w-4" />
            {isSaving ? "Saving..." : "Save configuration"}
          </Button>
        </CardFooter>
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
              <h4 className="flex items-center gap-2 font-medium">
                <HardDrive className="h-4 w-4" />
                How cache is used
              </h4>
              <dl className="divide-y divide-border/60">
                <DefinitionRow
                  icon={Database}
                  term="Anomaly detection"
                  description="Stores computed baselines for metric comparison"
                />
                <DefinitionRow
                  icon={Zap}
                  term="Performance"
                  description="Reduces repeated computations across health check runs"
                />
                <DefinitionRow
                  icon={Boxes}
                  term="Plugin data"
                  description="Scoped key-value storage for plugin-specific state"
                />
              </dl>
            </div>

            <div className="space-y-3">
              <h4 className="flex items-center gap-2 font-medium">
                <AlertTriangle className="h-4 w-4" />
                Configuration notes
              </h4>
              <dl className="divide-y divide-border/60">
                <DefinitionRow
                  icon={Gauge}
                  term="Max entries"
                  description="Limits memory usage; oldest entries are evicted first"
                />
                <DefinitionRow
                  icon={Timer}
                  term="Sweep interval"
                  description="How often expired entries are cleaned up"
                />
                <DefinitionRow
                  icon={Hourglass}
                  term="TTL"
                  description="Entries expire automatically when set with a time-to-live"
                />
              </dl>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
};
