import { defineMessages } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";

/** Translatable strings the command plugin itself owns. */
export const commandMessages = defineMessages({
  plugin: pluginMetadata,
  messages: {
    actions: "Actions",
  },
});

/** The palette group every registered command is listed under. */
export const COMMAND_CATEGORY = commandMessages.actions;
