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
  CardDescription,
  CardHeader,
  CardTitle,
  ConnectionTestPanel,
  SettingsSaveBar,
  PluginConfigForm,
  QueryErrorState,
  Disclosure,
  cn,
  useEditorForm,
} from "@checkstack/ui";
import { AlertTriangle } from "lucide-react";
import { queueSwitchNote } from "./queueWording.logic";

/**
 * The settings of the queue: which one, its connection, a test before saving
 * and one sentence on what saving does to the waiting jobs.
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
      fail: "Could not save the queue settings",
    },
  });
  const { pluginId: selectedPluginId, config } = editor.form;

  const handleSave = () => {
    if (!selectedPluginId) return;
    void editor.submit((form) => updateConfigMutation.mutateAsync(form));
  };

  const plugins: QueuePluginDto[] = pluginsList ?? [];
  const selectedPlugin = plugins.find((plugin) => plugin.id === selectedPluginId);
  const inUse =
    editor.data?.status === "active"
      ? plugins.find((plugin) => plugin.id === editor.data?.pluginId)
      : undefined;
  const switchNote =
    editor.dirty && selectedPlugin
      ? queueSwitchNote({ from: inUse, to: selectedPlugin })
      : undefined;
  const testMutation = queueClient.testConnection.useMutation();
  const onTest = () =>
    testMutation.mutateAsync({ pluginId: selectedPluginId, config });
  const isSaving = updateConfigMutation.isPending;
  const saveBlockedReason = canUpdate
    ? selectedPluginId
      ? undefined
      : "Choose a queue type"
    : "You can see these settings but not change them";
  const handoverWarnings = updateConfigMutation.data?.warnings ?? [];

  // Never an empty form after a failed read: saving it would replace the real settings.
  if (editor.isError) {
    return (
      <QueryErrorState error={editor.error} resource="queue settings" onRetry={editor.refetch} />
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Queue settings</CardTitle>
        <CardDescription>Choose where jobs wait for their turn.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        {handoverWarnings.length > 0 && (
          <Alert tone="warning">
            <AlertIcon>
              <AlertTriangle className="h-5 w-5" />
            </AlertIcon>
            <AlertContent>
              <AlertTitle>The new queue is on, but not everything moved</AlertTitle>
              <AlertDescription>
                Jobs that did not move will not run. If the old queue keeps them in Redis, they are
                still stored there: once it works again, switch back and save, then switch over
                again.
              </AlertDescription>
              <Disclosure label="Show details" className="mt-2">
                <ul className="mt-1 list-disc break-words pl-4 text-xs text-muted-foreground">
                  {handoverWarnings.map((text) => (
                    <li key={text}>{text}</li>
                  ))}
                </ul>
              </Disclosure>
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
            idleHint="Check that these settings work before you save. Nothing changes yet."
          />
        )}
        {switchNote && (
          <p
            role="status"
            className={cn("text-sm", switchNote.loses && "font-medium text-status-degraded-text")}
          >
            {switchNote.text}
          </p>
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
  );
};
