import type {
  SettingsStoreDefinition,
  Versioned,
} from "@checkstack/common";
import type { z } from "zod";

/**
 * Plugin-scoped stored configuration with automatic secret handling and
 * migration. Each plugin gets its own scoped instance that can only reach its
 * own configs.
 *
 * Every call names the config by `id` (PERSISTED: the stored row is found by it)
 * and carries its shape as a {@link Versioned}: schema, current version and the
 * migrations that carry an older stored row forward. Fields declared with
 * `secret()` are encrypted at rest and stripped by {@link getRedacted}.
 *
 * Fixed settings (one row per plugin, edited on a settings page) use
 * {@link SettingsService} with a `defineSettings` definition instead; this
 * service is for config rows addressed by a DYNAMIC id (one per strategy, per
 * user, per connection).
 */
export interface ConfigService {
  /**
   * Store a configuration: secrets are encrypted in place, at any depth, and
   * the row is stamped with `config.version`.
   *
   * A blank or absent secret keeps the stored one, so a form can send back what
   * {@link getRedacted} gave it; `SECRET_CLEAR_SENTINEL` removes it. An array
   * item keeps its secret only when it is certain which stored item it is
   * (same `id`, or unchanged); otherwise the call throws `SecretReentryError`.
   *
   * `complete: true` stores `data` exactly as given: an absent secret is
   * removed. Use it after `mergeConfigSecrets`, when you validate the merged
   * value yourself.
   */
  set<T>(args: {
    id: string;
    config: Versioned<T>;
    data: T;
    complete?: boolean;
  }): Promise<void>;

  /**
   * Load a configuration with secrets decrypted, migrated to `config.version`
   * (and re-saved when it was migrated). `undefined` when no row exists.
   */
  get<T>(args: { id: string; config: Versioned<T> }): Promise<T | undefined>;

  /**
   * Load several configurations of one shape in ONE database read, each
   * decrypted and migrated exactly as {@link get} does. The result holds an
   * entry per id that has a row; an id without a row is absent. Use it
   * wherever a page needs the same kind of row for a whole list (one per
   * channel, per person): a `get` per item makes one query per item.
   *
   * A row that cannot be read (decrypted, migrated or validated) fails the
   * whole call, as {@link get} does. Pass `onUnreadable` when one broken row
   * must not take the others down: it is told about the row, which is then
   * absent from the result. A failed database read always rejects.
   */
  getMany<T>(args: {
    entries: ReadonlyArray<{ id: string; config: Versioned<T> }>;
    onUnreadable?: (args: { id: string; error: unknown }) => void;
  }): Promise<Map<string, T>>;

  /**
   * Load a configuration with every secret removed, at any depth (safe to
   * return to a browser). A secret record value or array item reads as `""`.
   * `undefined` when no row exists.
   */
  getRedacted<T>(args: {
    id: string;
    config: Versioned<T>;
  }): Promise<Partial<T> | undefined>;

  /** Delete a configuration. */
  delete(args: { id: string }): Promise<void>;

  /** The config ids that exist for this plugin. */
  list(): Promise<string[]>;
}

/**
 * Typed access to the plugin's `defineSettings` definitions
 * (`coreServices.settings`), built over {@link ConfigService}.
 */
export interface SettingsService {
  /** The stored value, or the definition's default when never saved. Decrypted. */
  get<T extends z.ZodObject>(
    def: SettingsStoreDefinition<T>,
  ): Promise<z.infer<T>>;

  /**
   * The stored value (decrypted, migrated), or `undefined` when the row was
   * never saved. Use it where "never saved" is meaningful (an active-provider
   * pointer, a default that depends on the host): `get` hides the difference
   * behind the definition's `default`. Fields an older row lacks are NOT
   * filled from the default here; the value is exactly what was stored.
   */
  find<T extends z.ZodObject>(
    def: SettingsStoreDefinition<T>,
  ): Promise<z.infer<T> | undefined>;

  /**
   * The stored value with every secret removed, or `undefined` when the row
   * was never saved (the redacted counterpart of {@link SettingsService.find}).
   */
  findRedacted<T extends z.ZodObject>(
    def: SettingsStoreDefinition<T>,
  ): Promise<Partial<z.infer<T>> | undefined>;

  /** The stored value with every secret removed (what a read procedure returns). */
  getRedacted<T extends z.ZodObject>(
    def: SettingsStoreDefinition<T>,
  ): Promise<Partial<z.infer<T>>>;

  /** Store the whole value (a blank or absent secret keeps the stored one). */
  set<T extends z.ZodObject>(args: {
    def: SettingsStoreDefinition<T>;
    value: z.infer<T>;
  }): Promise<void>;

  /** Change the fields in `patch` and keep the rest. Returns the new value. */
  update<T extends z.ZodObject>(args: {
    def: SettingsStoreDefinition<T>;
    patch: Partial<z.infer<T>>;
  }): Promise<z.infer<T>>;

  /** Forget the stored row: the next read returns the default again. */
  reset<T extends z.ZodObject>(def: SettingsStoreDefinition<T>): Promise<void>;
}
