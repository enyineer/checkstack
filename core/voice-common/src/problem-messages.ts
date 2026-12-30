import { defineMessages } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";

/** Translatable sentences of the "Phone calls are not working" problem story. */
export const phoneProviderProblemMessages = defineMessages({
  plugin: pluginMetadata,
  messages: {
    headlineSetup: "Phone calls are not working: the phone setup is incomplete",
    headlineReach: "Phone calls are not working: the phone provider cannot be reached",
    headlineSignIn: "Phone calls are not working: the phone provider rejected the sign-in",
    headlineCall: "Phone calls are not working: the phone provider refuses calls",
    symptom: "On-call alerts can't reach people by phone; other channels still work",
    itemName: "{name}",
    itemContext: "The phone provider that places calls",
    factReason: "What went wrong",
    factFailedCalls: "Alert calls that failed",
    linkSettings: "Phone provider settings",
  },
});
