import { defineCapabilities } from "@checkstack/common";
import { voiceAccess } from "./access";
import { pluginMetadata } from "./plugin-metadata";

/**
 * Voice capabilities: what an admin grants.
 *
 * - `view` (view): see call flows and preview what a call says.
 * - `testCall` (operate): place a test call to your OWN saved number.
 * - `manage` (edit): create, edit and delete call flows (team-scopable, so a
 *   team manager changes what calls say for their team).
 * - `provider` (admin): choose the voice provider and manage its credentials.
 *   Global only: credentials are an instance-wide decision.
 */
export const voiceCapabilities = defineCapabilities({
  plugin: pluginMetadata,
  capabilities: {
    view: {
      title: "View call flows",
      description: "See the call flows and preview what a call says.",
      level: "view",
      rules: [voiceAccess.callFlow.read],
    },
    testCall: {
      title: "Place test calls",
      description: "Try a call flow by calling your own saved number.",
      level: "operate",
      rules: [voiceAccess.callFlow.operate],
      requires: ["view"],
    },
    manage: {
      title: "Manage call flows",
      description:
        "Create, edit and delete call flows: what calls say and what each key press does.",
      level: "edit",
      rules: [voiceAccess.callFlow.manage],
      requires: ["testCall"],
    },
    provider: {
      title: "Manage voice providers",
      description:
        "Choose the provider that places calls and manage its credentials.",
      level: "admin",
      rules: [voiceAccess.provider],
      requires: ["manage"],
    },
  },
});
