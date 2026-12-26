import { defineTransportPlugin, type TransportClient } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";

/**
 * Redis command for transport client.
 */
export interface RedisCommand {
  cmd: "PING" | "INFO" | "GET" | "SET" | "KEYS" | "CUSTOM";
  args?: string[];
}

/**
 * Redis command result.
 */
export interface RedisCommandResult {
  value: string | undefined;
  error?: string;
}

/**
 * Redis transport client for collector execution.
 */
export type RedisTransportClient = TransportClient<
  RedisCommand,
  RedisCommandResult
>;

/**
 * The Redis strategy plugin, typed by its transport client. Collectors list
 * it in `supportedPlugins`; the strategy declares it as its `transport`.
 */
export const redisTransportPlugin = defineTransportPlugin<RedisTransportClient>({
  pluginMetadata,
});
