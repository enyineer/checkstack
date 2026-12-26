import { resolveText, type QualifiedId, type Text } from "@checkstack/common";

// =============================================================================
// STRATEGY CATEGORIES
// =============================================================================

/**
 * The platform's category ids for health check strategies. A strategy's
 * `category` is REQUIRED: one of these, or a group of the plugin's own with its
 * `categoryLabel` ({@link StrategyCategoryId}). An id is never shown raw and
 * never derived into a label.
 */
export const StrategyCategory = {
  /** HTTP, DNS, TCP, Ping, UDP, SNMP, TLS */
  NETWORKING: "networking",
  /** Postgres, MySQL, Redis, MongoDB, ClickHouse */
  DATABASE: "database",
  /** SSH, Script, Hardware (CPU/Mem/Disk) */
  INFRASTRUCTURE: "infrastructure",
  /** Docker, Kubernetes, container health */
  CONTAINERIZATION: "containerization",
  /** S3, MinIO, NFS, backup verification */
  STORAGE: "storage",
  /** gRPC, GraphQL, WebSocket, SOAP */
  APPLICATION: "application",
  /** RabbitMQ, Kafka, MQTT, NATS, AMQP */
  MESSAGING: "messaging",
  /** SMTP, IMAP, POP3, deliverability */
  EMAIL: "email",
  /** AWS, Azure, GCP managed services */
  CLOUD: "cloud",
  /** Jenkins, GitLab, Jira, third-party APIs */
  INTEGRATION: "integration",
  /** LLM endpoints, model inference, GPU, API quotas */
  AI: "ai",
  /** TLS certificates, auth endpoints, OCSP, compliance */
  SECURITY: "security",
  /** MQTT devices, sensors, edge gateways */
  IOT: "iot",
  /** RCON, Source Query, game server protocols */
  GAMING: "gaming",
  /** Prometheus, metrics pipelines, log health */
  OBSERVABILITY: "observability",
  /** Catch-all for uncategorized strategies */
  OTHER: "other",
} as const;

/** One of the platform's category ids. */
export type StrategyCategory =
  (typeof StrategyCategory)[keyof typeof StrategyCategory];

/**
 * The group of a strategy: one of the platform's, or one of the plugin's own,
 * `<pluginId>.<id>` (which then needs a `categoryLabel`). The dot is what tells
 * a plugin's group from a misspelled platform one.
 */
export type StrategyCategoryId = StrategyCategory | QualifiedId;

// =============================================================================
// CATEGORY DISPLAY METADATA
// =============================================================================

interface CategoryMeta {
  /** Human-readable label for UI rendering */
  label: string;
  /** Sort order for UI grouping (lower = first) */
  order: number;
}

/**
 * Display metadata for each strategy category.
 * Used by the Strategy Picker page for grouping and ordering.
 */
export const STRATEGY_CATEGORY_META: Readonly<Record<string, CategoryMeta>> = {
  [StrategyCategory.NETWORKING]: { label: "Networking", order: 0 },
  [StrategyCategory.DATABASE]: { label: "Databases", order: 1 },
  [StrategyCategory.INFRASTRUCTURE]: { label: "Infrastructure", order: 2 },
  [StrategyCategory.CONTAINERIZATION]: {
    label: "Containerization",
    order: 3,
  },
  [StrategyCategory.STORAGE]: { label: "Storage", order: 4 },
  [StrategyCategory.APPLICATION]: { label: "Application", order: 5 },
  [StrategyCategory.MESSAGING]: { label: "Messaging", order: 6 },
  [StrategyCategory.EMAIL]: { label: "Email", order: 7 },
  [StrategyCategory.CLOUD]: { label: "Cloud", order: 8 },
  [StrategyCategory.INTEGRATION]: { label: "Integrations", order: 9 },
  [StrategyCategory.AI]: { label: "AI & machine learning", order: 10 },
  [StrategyCategory.SECURITY]: { label: "Security", order: 11 },
  [StrategyCategory.IOT]: { label: "IoT", order: 12 },
  [StrategyCategory.GAMING]: { label: "Gaming", order: 13 },
  [StrategyCategory.OBSERVABILITY]: { label: "Observability", order: 14 },
  [StrategyCategory.OTHER]: { label: "Other", order: 99 },
};

/** Where a plugin's own group sorts: after the platform's, before "Other". */
const PLUGIN_CATEGORY_ORDER = 50;

/** A category as the picker shows it. */
export interface StrategyCategoryDescription {
  id: string;
  /** Resolved, sentence-case label. */
  label: string;
  /** Ascending sort position of the group. */
  order: number;
}

/**
 * The group a strategy's `category` belongs to in the picker: the platform's
 * label and order for it, or the label the plugin declares for its own group.
 */
export function describeStrategyCategory({
  category,
  categoryLabel,
}: {
  category: StrategyCategoryId;
  categoryLabel?: Text;
}): StrategyCategoryDescription {
  if (
    !Object.hasOwn(STRATEGY_CATEGORY_META, category) &&
    categoryLabel !== undefined
  ) {
    return {
      id: category,
      label: resolveText(categoryLabel),
      order: PLUGIN_CATEGORY_ORDER,
    };
  }
  const meta =
    STRATEGY_CATEGORY_META[category] ??
    STRATEGY_CATEGORY_META[StrategyCategory.OTHER]!;
  return { id: category, label: meta.label, order: meta.order };
}

/**
 * Why a strategy may not use its `category`, or `undefined` when it may: a
 * platform category as it is, or a group in the plugin's own namespace with a
 * label. Checked when the strategy registers, so a misspelled category fails
 * the plugin's boot instead of landing under "Other".
 */
export function strategyCategoryProblem({
  category,
  categoryLabel,
  pluginId,
}: {
  category: string;
  categoryLabel?: Text;
  pluginId: string;
}): string | undefined {
  if (Object.hasOwn(STRATEGY_CATEGORY_META, category)) return undefined;
  if (!category.startsWith(`${pluginId}.`)) {
    return (
      `has the unknown category "${category}". Use a StrategyCategory value, ` +
      `or "${pluginId}.<id>" with a categoryLabel for a group of your own.`
    );
  }
  if (categoryLabel === undefined || resolveText(categoryLabel).trim() === "") {
    return `has its own category "${category}" but no categoryLabel. Set the name people see.`;
  }
  return undefined;
}
