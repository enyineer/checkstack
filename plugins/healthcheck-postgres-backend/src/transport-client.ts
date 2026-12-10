import { defineTransportPlugin, type TransportClient } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";

/**
 * SQL query request.
 */
export interface SqlQueryRequest {
  query: string;
}

/**
 * SQL query result.
 */
export interface SqlQueryResult {
  rowCount: number;
  error?: string;
}

/**
 * PostgreSQL transport client for query execution.
 */
export type PostgresTransportClient = TransportClient<
  SqlQueryRequest,
  SqlQueryResult
>;

/**
 * The PostgreSQL strategy plugin, typed by its transport client. Collectors list
 * it in `supportedPlugins`; the strategy declares it as its `transport`.
 */
export const postgresTransportPlugin = defineTransportPlugin<PostgresTransportClient>({
  pluginMetadata,
});
