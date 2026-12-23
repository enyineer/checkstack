import { pluginMetadata } from "./plugin-metadata";
import { defineConfigRegistry } from "@checkstack/common";

/**
 * The sign-in strategies, whose config a contract carries opaquely.
 * auth-backend validates it for the AI dry run.
 */
export const authStrategyRegistry = defineConfigRegistry({
  plugin: pluginMetadata,
  id: "strategies",
  label: "Sign-in strategy",
});
