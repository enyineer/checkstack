// =============================================================================
// STRATEGY CATEGORIES
// =============================================================================

/**
 * The category ids for health check strategies. A strategy's `category` is
 * REQUIRED and one of these: the platform owns every label, so a category id is
 * never shown raw and never derived into a label.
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

/** A category id. */
export type StrategyCategory =
  (typeof StrategyCategory)[keyof typeof StrategyCategory];

// =============================================================================
// CATEGORY DISPLAY METADATA
// =============================================================================

interface CategoryMeta {
  /** Human-readable label for UI rendering */
  label: string;
  /** Sort order for UI grouping (lower = first) */
  sortOrder: number;
}

/**
 * Display metadata for each strategy category.
 * Used by the Strategy Picker page for grouping and ordering.
 */
export const STRATEGY_CATEGORY_META: Readonly<Record<string, CategoryMeta>> = {
  [StrategyCategory.NETWORKING]: { label: "Networking", sortOrder: 0 },
  [StrategyCategory.DATABASE]: { label: "Databases", sortOrder: 1 },
  [StrategyCategory.INFRASTRUCTURE]: { label: "Infrastructure", sortOrder: 2 },
  [StrategyCategory.CONTAINERIZATION]: {
    label: "Containerization",
    sortOrder: 3,
  },
  [StrategyCategory.STORAGE]: { label: "Storage", sortOrder: 4 },
  [StrategyCategory.APPLICATION]: { label: "Application", sortOrder: 5 },
  [StrategyCategory.MESSAGING]: { label: "Messaging", sortOrder: 6 },
  [StrategyCategory.EMAIL]: { label: "Email", sortOrder: 7 },
  [StrategyCategory.CLOUD]: { label: "Cloud", sortOrder: 8 },
  [StrategyCategory.INTEGRATION]: { label: "Integrations", sortOrder: 9 },
  [StrategyCategory.AI]: { label: "AI & machine learning", sortOrder: 10 },
  [StrategyCategory.SECURITY]: { label: "Security", sortOrder: 11 },
  [StrategyCategory.IOT]: { label: "IoT", sortOrder: 12 },
  [StrategyCategory.GAMING]: { label: "Gaming", sortOrder: 13 },
  [StrategyCategory.OBSERVABILITY]: { label: "Observability", sortOrder: 14 },
  [StrategyCategory.OTHER]: { label: "Other", sortOrder: 99 },
};

/** A category as the picker shows it. */
export interface StrategyCategoryDescription {
  id: string;
  /** Resolved, sentence-case label. */
  label: string;
  /** Ascending sort position of the group. */
  sortOrder: number;
}

/**
 * The group a strategy's `category` belongs to in the picker: the platform's
 * label and order for it.
 */
export function describeStrategyCategory({
  category,
}: {
  category: StrategyCategory;
}): StrategyCategoryDescription {
  const meta = STRATEGY_CATEGORY_META[category] ?? STRATEGY_CATEGORY_META[StrategyCategory.OTHER]!;
  return { id: category, label: meta.label, sortOrder: meta.sortOrder };
}
