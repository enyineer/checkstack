import type { Versioned } from "./config-versioning";
import type { LucideIconName } from "./icons";
import type { Text } from "./text";

/**
 * The ONE shape every registry entry shares: a health-check strategy, a
 * notification strategy, an automation action or trigger, an integration
 * provider, a telemetry source, a status-page widget, a dashboard block, a
 * queue or cache backend. Each registry's own definition `extends` it with what
 * is specific to that kind and is contributed with `register(definition)` on the
 * registry's extension point.
 *
 * - `id` is PERSISTED (stored rows name the entry by it); once shipped it never
 *   changes. Registries that qualify ids with the contributing plugin do so
 *   themselves.
 * - `config` carries the stored shape as a `Versioned`: schema, current version
 *   and the migrations that carry an older stored config forward. Its `secret()`
 *   fields are encrypted, redacted on read and left out of AI output.
 */
export interface RegistryDefinition<TConfig = unknown> {
  id: string;
  /** Sentence-case name people see. */
  label: Text;
  description?: Text;
  icon?: LucideIconName;
  /** The stored config shape (version 1 for an entry that never changed). */
  config: Versioned<TConfig>;
}
