import {
  defineTransportPlugin,
  type TransportClient,
} from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";

/** One read-only GET against the Kubernetes API server. */
export interface KubernetesRequest {
  /** Absolute API path, e.g. `/apis/apps/v1/namespaces/web/deployments/api`. */
  path: string;
  /** Query parameters, e.g. `{ labelSelector: "app=api", limit: "500" }`. */
  query?: Record<string, string>;
}

/**
 * The API server's answer. A 404 is a COMPLETED answer ("no such object"),
 * so is any 200 body, however unhealthy the workload it describes. `error` is
 * reserved for "no usable answer": unreachable server, TLS failure, timeout,
 * 401/403 (credentials or RBAC wrong, so the probe cannot run) or a 5xx.
 */
export interface KubernetesResponse {
  statusCode: number;
  /** Parsed JSON body (`undefined` for a 404 or an empty body). */
  body?: unknown;
  /** The list was cut at `limit`: the server has more objects. */
  truncated?: boolean;
  error?: string;
}

export type KubernetesTransportClient = TransportClient<
  KubernetesRequest,
  KubernetesResponse
>;

/**
 * The Kubernetes strategy plugin, typed by its transport client. Collectors
 * list it in `supportedPlugins`; the strategy declares it as its `transport`.
 */
export const kubernetesTransportPlugin =
  defineTransportPlugin<KubernetesTransportClient>({ pluginMetadata });
