import { createOwnedRegistry } from "@checkstack/backend-api";
import type { VoiceProvider } from "@checkstack/voice-backend-api";

/**
 * The registered voice providers. Registration is buffered by the extension
 * point. Every provider is served under its QUALIFIED id (`<pluginId>.<id>`):
 * the objects `get` and `list` return carry that id, so nothing downstream ever
 * sees (or stores) a local id.
 */
export interface ProviderRegistry {
  /** Register for `owner`. A duplicate qualified id throws, naming both plugins. */
  register(args: {
    provider: VoiceProvider;
    owner: { pluginId: string };
  }): void;
  /** The provider with this QUALIFIED id. */
  get(id: string): VoiceProvider | undefined;
  /** Every provider, sorted by qualified id, each carrying its qualified id. */
  list(): VoiceProvider[];
}

const LOCAL_ID_PATTERN = /^[a-z][\da-z-]{0,31}$/;

export function createProviderRegistry(): ProviderRegistry {
  const providers = createOwnedRegistry<VoiceProvider>({
    name: "voice.provider",
    idMode: "prefix",
    validate: ({ definition, owner }) => {
      if (!LOCAL_ID_PATTERN.test(definition.id)) {
        throw new Error(
          `Voice provider id "${definition.id}" of plugin '${owner.pluginId}' must be lowercase letters, digits and hyphens (max 32).`,
        );
      }
    },
  });
  const view = ({
    id,
    definition,
  }: {
    id: string;
    definition: VoiceProvider;
  }): VoiceProvider => ({
    ...definition,
    id,
  });
  return {
    register: ({ provider, owner }) => {
      providers.register({ owner, definition: provider });
    },
    get: (id) => {
      const entry = providers.getEntry(id);
      return entry ? view(entry) : undefined;
    },
    list: () =>
      providers
        .entries()
        .map((entry) => view(entry))
        .toSorted((a, b) => a.id.localeCompare(b.id)),
  };
}
