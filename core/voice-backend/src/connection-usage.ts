import { resolveSettingsPath } from "@checkstack/common";
import type { ConnectionUsageContributor } from "@checkstack/integration-backend-api";
import { pluginMetadata, voiceAccess, voiceSettingsPage } from "@checkstack/voice-common";
import type { AssistantSettingsService } from "./assistant-settings";

/** Tells the integrations page that voice calls speak through an AI connection. */
export function createVoiceConnectionUsage({
  settings,
}: {
  settings: Pick<AssistantSettingsService, "connectionId">;
}): ConnectionUsageContributor {
  return {
    id: pluginMetadata.pluginId,
    label: "Voice call setup",
    // One setting for the whole platform: only the global rule opens it.
    access: { pluginMetadata, rule: voiceAccess.provider },
    async listUses({ connectionId }) {
      if ((await settings.connectionId()) !== connectionId) return [];
      return [
        {
          objectId: "assistant",
          objectName: "The assistant in voice calls",
          href: resolveSettingsPath({ page: voiceSettingsPage, section: "assistant" }),
        },
      ];
    },
  };
}
