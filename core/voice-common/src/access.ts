import { defineAccessRule, defineResource } from "@checkstack/common";

import { pluginMetadata } from "./plugin-metadata";

/**
 * Call flows: a team-scopable resource. Read shows flows and previews; operate
 * places a test call to your own number; manage creates, edits and deletes
 * flows (global flows, or the flows of a team you may create for).
 */
export const voiceCallFlowResource = defineResource({
  plugin: pluginMetadata,
  id: "call-flow",
    label: "Call flow",
    labelPlural: "Call flows",
    levels: {
      read: { description: "View call flows" },
      operate: { description: "Place a test call to your own number" },
      manage: { description: "Create, edit and delete call flows" },
    },
  });

/**
 * Phone providers and the platform voice settings (which provider places
 * calls, its credentials). Global-only: provider credentials are an
 * instance-wide decision, not a team's.
 */
export const voiceProviderManageRule = defineAccessRule({
  plugin: pluginMetadata,
  resource: "provider", label: "Phone provider", labelPlural: "Phone providers",
  level: "manage",
  description: "Choose the phone provider and manage its credentials",
});

/** Rules by name, for `proc({ access: [...] })`. */
export const voiceAccess = {
  callFlow: voiceCallFlowResource.rules,
  provider: voiceProviderManageRule,
};

/** Resource types by name, for capability call sites. */
export const voiceResourceTypes = {
  callFlow: voiceCallFlowResource.type,
};
