import type { Versioned } from "./config-versioning";
import type { PluginIcon } from "./icons";
import type { Text } from "./text";

/**
 * Capability flags a registry entry declares about itself. A registry that
 * consumes them narrows the record with the second type parameter of
 * {@link RegistryDefinition} (`{ distributed: boolean; persistent: boolean }`
 * for a queue backend), so the platform decides behaviour from a DECLARED flag
 * and never from the entry's id (`id === "memory"`).
 */
export type RegistryCapabilities = Readonly<
  Record<string, boolean | number | string>
>;

/**
 * Why and since when a registry entry is on its way out. A deprecated entry
 * stays registered and keeps working (stored rows name it by id), the UI only
 * stops offering it for NEW use and shows the reason.
 */
export interface RegistryDeprecation {
  /** One sentence for the person using the entry: why, and what to use instead. */
  reason: Text;
  /** The plugin version that deprecated the entry (semver), when known. */
  since?: string;
  /** The id of the entry that replaces this one, when there is one. */
  replacedBy?: string;
}

/** How mature an entry is. Absent means `"stable"`. */
export type RegistryStability = "stable" | "beta" | "experimental";

/** The `order` of an entry that declares none (sorts after every explicit order below it). */
export const DEFAULT_REGISTRY_ORDER = 1000;

/**
 * The ONE shape every registry entry shares: a health-check strategy, a
 * notification strategy, an automation action or trigger, an integration
 * provider, a telemetry source, a status-page widget, a dashboard block, a
 * queue or cache backend. Each registry's own definition `extends` it with what
 * is specific to that kind and is contributed with `register(definition)` on the
 * registry's extension point.
 *
 * Every field except `id`, `label` and `config` is OPTIONAL and additive: a
 * registry grows by reading more of them, never by changing one.
 *
 * - `id` is PERSISTED (stored rows name the entry by it); once shipped it never
 *   changes. Registries that qualify ids with the contributing plugin do so
 *   themselves (see `createOwnedRegistry` in `@checkstack/backend-api`).
 * - `config` carries the stored shape as a `Versioned`: schema, current version
 *   and the migrations that carry an older stored config forward. Its `secret()`
 *   fields are encrypted, redacted on read and left out of AI output.
 * - `order` is THE ordering name platform-wide: ascending, ties broken by the
 *   resolved label. Never invent `priority`, `rank`, `sortOrder` or `position`
 *   on a definition; use {@link compareRegistryEntries} to sort.
 */
export interface RegistryDefinition<
  TConfig = unknown,
  TCapabilities extends RegistryCapabilities = RegistryCapabilities,
> {
  id: string;
  /** Sentence-case name people see. */
  label: Text;
  description?: Text;
  /**
   * A lucide / built-in brand icon name, OR the plugin's own logo as
   * `{ svg }` / `{ url }` (see {@link PluginIcon}); a third party never needs a
   * core edit to show its brand.
   */
  icon?: PluginIcon;
  /** The stored config shape (version 1 for an entry that never changed). */
  config: Versioned<TConfig>;
  /** Link to the entry's documentation (an absolute https URL or a docs path). */
  docsUrl?: string;
  /**
   * Open grouping label for pickers (`"database"`, `"chat"`, ...). The
   * registry's owner documents the well-known values and renders an unknown one
   * as "Other" with a label derived from the string; it is never a closed enum.
   */
  category?: string;
  /** Ascending sort position in pickers; see {@link DEFAULT_REGISTRY_ORDER}. */
  order?: number;
  /** Set to retire the entry from pickers while stored rows keep working. */
  deprecated?: RegistryDeprecation;
  /** Absent means `"stable"`. */
  stability?: RegistryStability;
  /** The plugin version that introduced the entry (semver). */
  since?: string;
  /** Extra search terms for pickers and the command palette. */
  keywords?: readonly Text[];
  /** Declared capability flags; the registry's owner narrows the type. */
  capabilities?: TCapabilities;
}
