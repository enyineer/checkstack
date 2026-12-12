import { readyData, usePluginClient } from "@checkstack/frontend-api";
import {
  QueuePluginDto,
  QueueApi,
} from "@checkstack/queue-common";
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
  PluginConfigForm,
  useEditorForm,
} from "@checkstack/ui";
import { AlertTriangle, Save, Info, Gauge, Activity } from "lucide-react";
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
      ok: "Configuration saved successfully!",
      fail: "Failed to save queue configuration",
    },
  });
  const { pluginId: selectedPluginId, config } = editor.form;

  const handleSave = () => {
    if (!selectedPluginId) return;
    void editor.submit((form) => updateConfigMutation.mutateAsync(form));
  };

  const isMemoryQueue = selectedPluginId === "memory";
  const plugins: QueuePluginDto[] = pluginsList ?? [];
  const isSaving = updateConfigMutation.isPending;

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
          {isMemoryQueue && (
            <Alert variant="warning">
              <AlertTriangle className="h-5 w-5" />
              <div>
                <AlertTitle>In-memory queue warning</AlertTitle>
                <AlertDescription>
                  The in-memory queue is suitable for development and
                  single-instance deployments only. It will not scale across
                  multiple instances and jobs will be lost on restart. For
                  production environments with multiple instances, consider
                  using a persistent queue implementation.
                </AlertDescription>
              </div>
            </Alert>
          )}

          <PluginConfigForm
            label="Queue plugin"
            plugins={plugins}
            selectedPluginId={selectedPluginId}
            onPluginChange={(value) =>
              editor.setForm({ pluginId: value, config: {} })
            }
            config={config}
            onConfigChange={(next) => editor.patch({ config: next })}
            disabled={!canUpdate}
          />
        </CardContent>
        <CardFooter className="flex justify-end gap-2">
          <Button onClick={handleSave} disabled={!canUpdate || isSaving}>
            <Save className="mr-2 h-4 w-4" />
            {isSaving ? "Saving..." : "Save configuration"}
          </Button>
        </CardFooter>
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
              <h4 className="flex items-center gap-2 font-medium">
                <Gauge className="h-4 w-4" />
                Concurrency settings
              </h4>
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
              <p className="text-xs text-muted-foreground mt-2">
                Formula: throughput ≈ concurrency / avg_job_duration
              </p>
            </div>

            <div className="space-y-2">
              <h4 className="flex items-center gap-2 font-medium">
                <Activity className="h-4 w-4" />
                Bottleneck indicators
              </h4>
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
                  <strong>DB connection errors</strong>: Reduce concurrency or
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
