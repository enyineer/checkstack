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
 * MySQL transport client for query execution.
 */
export type MysqlTransportClient = TransportClient<
  SqlQueryRequest,
  SqlQueryResult
>;

/**
 * The MySQL strategy plugin, typed by its transport client. Collectors list
 * it in `supportedPlugins`; the strategy declares it as its `transport`.
 */
export const mysqlTransportPlugin = defineTransportPlugin<MysqlTransportClient>({
  pluginMetadata,
});
