import { CHANGES_SAVED } from "@checkstack/common";
import { SettingsForm } from "@checkstack/ui";
import { readyData, usePluginClient } from "@checkstack/frontend-api";
import { callRetentionSettings, VoiceApi } from "@checkstack/voice-common";

/** How long finished phone calls are kept. */
export function CallHistorySection() {
  const client = usePluginClient(VoiceApi);
  // gcTime: 0 so a warm cache cannot race the one-shot seed in the form.
  // `readyData`: the form's prefill only (it falls back to the schema defaults).
  const fetched = readyData(
    client.getCallRetentionSettings.useGatedQuery(
      {},
      { gcTime: 0, keepOnError: true },
    ),
  );
  const save = client.setCallRetentionSettings.useGatedMutation({
    toast: { ok: CHANGES_SAVED, fail: "Could not save the call history setting" },
  });
  return (
    save.allowed && (
      <SettingsForm
        settings={callRetentionSettings}
        value={fetched}
        onSave={(value) => save.mutate(value)}
        pending={save.isPending}
      />
    )
  );
}
