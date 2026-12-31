import { CHANGES_SAVED } from "@checkstack/common";
import { readyData, usePluginClient } from "@checkstack/frontend-api";
import {
  type CachePluginDto,
  CacheApi,
} from "@checkstack/cache-common";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  ConnectionTestPanel,
  PluginConfigForm,
  QueryErrorState,
  SettingsSaveBar,
  useEditorForm,
} from "@checkstack/ui";
import { CACHE_SWITCH_NOTE } from "./cacheWording.logic";

/**
 * The settings of the cache: which one, its connection, a test before saving
 * and one sentence on what saving does to the cached data.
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
      fail: "Could not save the cache settings",
    },
  });
  const { pluginId: selectedPluginId, config } = editor.form;

  const handleSave = () => {
    if (!selectedPluginId) return;
    void editor.submit((form) => updateConfigMutation.mutateAsync(form));
  };

  const plugins: CachePluginDto[] = pluginsList ?? [];
  const testMutation = cacheClient.testConnection.useMutation();
  const onTest = () =>
    testMutation.mutateAsync({ pluginId: selectedPluginId, config });
  const isSaving = updateConfigMutation.isPending;
  const saveBlockedReason = canUpdate
    ? selectedPluginId
      ? undefined
      : "Choose a cache type"
    : "You can see these settings but not change them";

  // Never an empty form after a failed read: saving it would replace the real settings.
  if (editor.isError) {
    return (
      <QueryErrorState error={editor.error} resource="cache settings" onRetry={editor.refetch} />
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Cache settings</CardTitle>
        <CardDescription>Choose where Checkstack keeps the cache.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        <PluginConfigForm
          label="Cache type"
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
        {editor.dirty && (
          <p role="status" className="text-sm">
            {CACHE_SWITCH_NOTE}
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
