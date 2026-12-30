import { extensionScope } from "@checkstack/frontend-api";
import { resolveSettingsPath } from "@checkstack/common";
import {
  defineStoryLinkResolver,
  storyLinkKey,
} from "@checkstack/problems-common";
import {
  pluginMetadata,
  VoiceApi,
  voiceSettingsPage,
} from "@checkstack/voice-common";

/**
 * Resolves the "voice" story links (the phone provider settings). Reading the
 * provider health needs the right to manage the provider, so a caller without
 * it gets null and the link is hidden.
 */
export const voiceStoryLinkResolver = defineStoryLinkResolver({
  scope: extensionScope({ plugin: pluginMetadata }),
  namespace: "voice",
  resolve: async ({ links, client }) => {
    const readable = await client(VoiceApi)
      .getProviderHealth.call({})
      .then(
        () => true,
        () => false,
      );
    return Object.fromEntries(
      links.map((link) => [
        storyLinkKey(link),
        readable
          ? {
              name: "Phone provider settings",
              href: resolveSettingsPath({ page: voiceSettingsPage, section: "provider" }),
            }
          : null,
      ]),
    );
  },
});
