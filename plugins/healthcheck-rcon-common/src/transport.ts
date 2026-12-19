import { defineTransportPlugin, type TransportClient } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";

// ============================================================================
// RCON TRANSPORT TYPES
// ============================================================================

/**
 * RCON command execution result.
 */
export interface RconResult {
  /** Response text from the RCON command */
  response: string;
}

/**
 * RCON transport client type.
 * Commands are strings (RCON commands), results include the response text.
 */
export type RconTransportClient = TransportClient<string, RconResult>;

/**
 * The RCON strategy plugin, typed by its transport client. Collectors list
 * it in `supportedPlugins`; the strategy declares it as its `transport`.
 */
export const rconTransportPlugin = defineTransportPlugin<RconTransportClient>({
  pluginMetadata,
});
