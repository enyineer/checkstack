import type { StrategyTemplate } from "@checkstack/healthcheck-backend-api";
import { StrategyCategory } from "@checkstack/healthcheck-common";

/**
 * Ready-made starting points for services that speak HTTP/JSON, offered as
 * types of the HTTP strategy. Each is an HTTP request item with the URL path
 * and the rules for that service already filled in; the user replaces the
 * host and (where the service needs it) fills in the credentials.
 *
 * The strategy and collector ids are strings on purpose: this plugin
 * contributes to the health-check platform and never imports the HTTP plugin.
 */

/** Qualified id of the HTTP strategy (`<plugin id>.<strategy id>`). */
export const HTTP_STRATEGY_ID = "healthcheck-http.http";
const HTTP_REQUEST = "healthcheck-http.request";

/** HTTP basic auth: the strategy then shows the user name and password fields. */
const BASIC_AUTH = { authType: "basic" } as const;

export const presetTemplates: ReadonlyArray<StrategyTemplate> = [
  {
    id: "elasticsearch-cluster-health",
    label: "Elasticsearch or OpenSearch cluster",
    description:
      "Cluster health: status green or yellow, unassigned shards and node count.",
    icon: "Database",
    category: StrategyCategory.DATABASE,
    config: BASIC_AUTH,
    collectors: [
      {
        collectorId: HTTP_REQUEST,
        config: { url: "https://elasticsearch.example.com:9200/_cluster/health" },
        assertions: [
          { id: "es-http", field: "statusCode", operator: "lessThan", value: 400, severity: "unhealthy" },
          // red: at least one primary shard is missing, data is unavailable.
          { id: "es-not-red", field: "body", jsonPath: "$.status", operator: "notEquals", value: "red", severity: "unhealthy" },
          // yellow: all primaries are fine but a replica is unassigned.
          { id: "es-green", field: "body", jsonPath: "$.status", operator: "equals", value: "green", severity: "degraded" },
          { id: "es-unassigned", field: "body", jsonPath: "$.unassigned_shards", operator: "equals", value: 0, severity: "degraded" },
          { id: "es-nodes", field: "body", jsonPath: "$.number_of_nodes", operator: "greaterThanOrEqual", value: 1, severity: "unhealthy" },
        ],
      },
    ],
  },
  {
    id: "rabbitmq-alarms",
    label: "RabbitMQ alarms",
    description:
      "Node health through the management API: no memory or disk alarm is raised.",
    icon: "Inbox",
    category: StrategyCategory.MESSAGING,
    config: BASIC_AUTH,
    collectors: [
      {
        collectorId: HTTP_REQUEST,
        config: { url: "http://rabbitmq.example.com:15672/api/health/checks/alarms" },
        assertions: [
          { id: "rmq-alarms-ok", field: "body", jsonPath: "$.status", operator: "equals", value: "ok", severity: "unhealthy" },
        ],
      },
    ],
  },
  {
    id: "rabbitmq-queue",
    label: "RabbitMQ queue",
    description:
      "One queue: messages waiting and consumers attached. In the address, %2F stands for the default virtual host.",
    icon: "Inbox",
    category: StrategyCategory.MESSAGING,
    config: BASIC_AUTH,
    collectors: [
      {
        collectorId: HTTP_REQUEST,
        config: { url: "http://rabbitmq.example.com:15672/api/queues/%2F/my-queue" },
        assertions: [
          { id: "rmq-queue-http", field: "statusCode", operator: "lessThan", value: 400, severity: "unhealthy" },
          { id: "rmq-queue-consumers", field: "body", jsonPath: "$.consumers", operator: "greaterThanOrEqual", value: 1, severity: "unhealthy" },
          { id: "rmq-queue-depth", field: "body", jsonPath: "$.messages", operator: "lessThan", value: 1000, severity: "degraded" },
        ],
      },
    ],
  },
  {
    id: "rabbitmq-overview",
    label: "RabbitMQ cluster overview",
    description:
      "Totals across the cluster: messages queued and consumers connected.",
    icon: "Inbox",
    category: StrategyCategory.MESSAGING,
    config: BASIC_AUTH,
    collectors: [
      {
        collectorId: HTTP_REQUEST,
        config: { url: "http://rabbitmq.example.com:15672/api/overview" },
        assertions: [
          { id: "rmq-ov-http", field: "statusCode", operator: "lessThan", value: 400, severity: "unhealthy" },
          { id: "rmq-ov-consumers", field: "body", jsonPath: "$.object_totals.consumers", operator: "greaterThanOrEqual", value: 1, severity: "degraded" },
          { id: "rmq-ov-depth", field: "body", jsonPath: "$.queue_totals.messages", operator: "lessThan", value: 10_000, severity: "degraded" },
        ],
      },
    ],
  },
];
