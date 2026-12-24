import { defineMessages } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";

/**
 * Translatable sentences of the "GitOps sync failing" problem story. Keys are
 * `gitops.<name>`; `{name}` placeholders are filled from the stored params.
 */
export const gitopsProblemMessages = defineMessages({
  plugin: pluginMetadata,
  messages: {
    headline: "GitOps sync from “{target}” on {host} failed",
    headlineRecovered: "GitOps sync from “{target}” on {host} works again",
    symptom: "Could not read the repository",
    symptomRecovered: "The repository is readable again",
    itemRepository: "{target}",
    itemContext: "On {host}",
    factError: "Error",
    factHost: "Host",
    factSyncEvery: "Synced every",
    linkProvider: "GitOps provider {target}",
    linkOpenProvider: "Open GitOps provider",
  },
});
