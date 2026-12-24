import { CHANGES_SAVED } from "@checkstack/common";
import { readyData, usePluginClient } from "@checkstack/frontend-api";
import {
  type QueuePluginDto,
  QueueApi,
} from "@checkstack/queue-common";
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
  SettingsSaveBar,
  PluginConfigForm,
  useEditorForm,
  Subheading,
} from "@checkstack/ui";
import { AlertTriangle, Info, Gauge, Activity } from "lucide-react";
import { queueBackendWarning } from "./queueBackendWarning.logic";
import { QueueLagAlert } from "./QueueLagAlert";
import { LagThresholdsCard } from "./LagThresholdsCard";

/**
 * Queue configuration tab component.
 *
 * Renders as a registered tab of its settings page.
 * Extracted from the former QueueConfigPage.
 *
 * Receives `canUpdate` from the infrastructure shell instead of
 * querying access internally (the shell handles per-tab access).
 */
export const QueueConfigTab = ({ canUpdate }: { canUpdate: boolean }) => {
  const queueClient = usePluginClient(QueueApi);

  // Fetch plugins and configuration. `gcTime: 0` is load-bearing: the form
  // is seeded from this query exactly once via `useEditorForm` below,
  // so a stale-while-revalidate cache hit can never race the one-shot init.
  // `readyData`: the plugin picker's options only.
  const pluginsList = readyData(queueClient.getPlugins.useGatedQuery());
  const editor = useEditorForm({
    useLoader: (options) =>
      queueClient.getConfiguration.useGatedQuery(undefined, options),
    toForm: (loaded) => ({
      pluginId: loaded.pluginId,
      config: loaded.config as Record<string, unknown>,
    }),
    initial: { pluginId: "", config: {} as Record<string, unknown> },
  });
  const updateConfigMutation = queueClient.updateConfiguration.useMutation({
    toast: {
      ok: CHANGES_SAVED,
      fail: "Could not save the queue configuration",
    },
  });
  const { pluginId: selectedPluginId, config } = editor.form;

  const handleSave = () => {
    if (!selectedPluginId) return;
    void editor.submit((form) => updateConfigMutation.mutateAsync(form));
  };

  const plugins: QueuePluginDto[] = pluginsList ?? [];
  const selectedPlugin = plugins.find((plugin) => plugin.id === selectedPluginId);
  const warning = queueBackendWarning({
    capabilities: selectedPlugin?.capabilities,
  });
  const testMutation = queueClient.testConnection.useMutation();
  const onTest = () =>
    testMutation.mutateAsync({ pluginId: selectedPluginId, config });
  const unavailableReason =
    editor.data?.status === "unavailable"
      ? (editor.data.unavailableReason ??
        "The active queue backend is not installed.")
      : undefined;
  const isSaving = updateConfigMutation.isPending;
  const saveBlockedReason = canUpdate
    ? selectedPluginId
      ? undefined
      : "Select a queue type"
    : "You may view the queue configuration but not change it";
  const handoverWarnings = updateConfigMutation.data?.warnings ?? [];

  return (
    <div className="space-y-6">
      <QueueLagAlert requireAccess={false} />
      <Card>
        <CardHeader>
          <CardTitle>Queue configuration</CardTitle>
          <p className="text-sm text-muted-foreground">
            Select and configure the queue plugin
          </p>
        </CardHeader>
        <CardContent className="space-y-6">
          {unavailableReason !== undefined && (
            <Alert tone="danger">
              <AlertIcon>
                <AlertTriangle className="h-5 w-5" />
              </AlertIcon>
              <AlertContent>
                <AlertTitle>Queue backend unavailable</AlertTitle>
                <AlertDescription>
                  {unavailableReason} Jobs cannot be enqueued until you install
                  the backend again or save another one below.
                </AlertDescription>
              </AlertContent>
            </Alert>
          )}

          {handoverWarnings.length > 0 && (
            <Alert tone="warning">
              <AlertIcon>
                <AlertTriangle className="h-5 w-5" />
              </AlertIcon>
              <AlertContent>
                <AlertTitle>The new queue is active, with a problem</AlertTitle>
                <AlertDescription>
                  Not everything could be moved from the previous one:
                  <ul className="mt-1 list-disc pl-4">
                    {handoverWarnings.map((text) => (
                      <li key={text}>{text}</li>
                    ))}
                  </ul>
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
            label="Queue type"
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
              idleHint="Check that Checkstack can reach the queue backend with these settings before you save."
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

      {canUpdate && <LagThresholdsCard />}

      {/* Performance Guidance */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Info className="h-5 w-5" />
            Performance tuning
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-2">
              <Subheading headingLevel={4} icon={<Gauge />}>
                Concurrency settings
              </Subheading>
              <ul className="text-sm text-muted-foreground space-y-1 list-disc list-inside">
                <li>
                  <strong>Default (10)</strong>: Conservative, safe for most
                  workloads
                </li>
                <li>
                  <strong>Moderate (25-50)</strong>: Good for I/O-bound health
                  checks
                </li>
                <li>
                  <strong>Aggressive (100)</strong>: Maximum, monitor resource
                  usage
                </li>
              </ul>
            </div>

            <div className="space-y-2">
              <Subheading headingLevel={4} icon={<Activity />}>
                Bottleneck indicators
              </Subheading>
              <ul className="text-sm text-muted-foreground space-y-1 list-disc list-inside">
                <li>
                  <strong>Jobs queueing</strong>: Increase concurrency or
                  scale horizontally
                </li>
                <li>
                  <strong>High CPU (&gt;70%)</strong>: Scale horizontally,
                  don&apos;t increase concurrency
                </li>
                <li>
                  <strong>Database connection errors</strong>: Reduce concurrency or
                  increase pool
                </li>
                <li>
                  <strong>Rate limit errors</strong>: Reduce concurrency for
                  external checks
                </li>
              </ul>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
};
