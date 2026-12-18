import { resolveText, type Text } from "@checkstack/common";

// =============================================================================
// STRATEGY CATEGORIES
// =============================================================================

/**
 * The WELL-KNOWN category ids for health check strategies. A strategy's
 * `category` is an OPEN string: pick one of these for the shared grouping and
 * label, or declare your own id with a `categoryLabel` (an unknown id is never
 * rejected; it is grouped under its own label, see
 * {@link describeStrategyCategory}).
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

/** A well-known category id. The `category` of a strategy may be any string. */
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

/** Where a category the platform does not know sorts: after the known ones, before "Other". */
export const UNKNOWN_CATEGORY_SORT_ORDER = 50;

/** A category as the picker shows it. */
export interface StrategyCategoryDescription {
  id: string;
  /** Resolved, sentence-case label. */
  label: string;
  /** Ascending sort position of the group. */
  sortOrder: number;
}

/** `"my-category"` becomes `"My category"`. */
function labelFromCategoryId({ category }: { category: string }): string {
  const words = category.replaceAll(/[-_.]+/g, " ").trim();
  return words.length === 0
    ? "Other"
    : words.charAt(0).toUpperCase() + words.slice(1);
}

/**
 * The group a strategy's `category` belongs to in the picker. A well-known id
 * carries the platform's label and order; any other id (a plugin's own
 * category) uses the strategy's `categoryLabel` when it declares one, else a
 * label derived from the id, and sorts after the known ones. An absent
 * category is "other". Never throws: an unknown category must not break the
 * picker for everyone.
 */
export function describeStrategyCategory({
  category,
  categoryLabel,
}: {
  category?: string;
  categoryLabel?: Text;
}): StrategyCategoryDescription {
  const id =
    category && category.length > 0 ? category : StrategyCategory.OTHER;
  const known = STRATEGY_CATEGORY_META[id];
  if (known) return { id, label: known.label, sortOrder: known.sortOrder };
  return {
    id,
    label:
      categoryLabel === undefined
        ? labelFromCategoryId({ category: id })
        : resolveText(categoryLabel),
    sortOrder: UNKNOWN_CATEGORY_SORT_ORDER,
  };
}
