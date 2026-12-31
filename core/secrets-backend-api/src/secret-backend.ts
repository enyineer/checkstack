import { pluginMetadata } from "@checkstack/secrets-common";
import { createExtensionPoint } from "@checkstack/backend-api";
import type {
  ConnectionTestOutcome,
  FormDefinition,
  RegistryDefinition,
} from "@checkstack/common";
import type {
  SecretMetadata,
  SecretsBackendConfigValues,
} from "@checkstack/secrets-common";

/**
 * What a secret backend declares about itself. The platform decides behavior
 * from these flags and never from a backend's id or from which methods happen
 * to be present.
 */
export type SecretBackendCapabilities = {
  /**
   * Whether Checkstack may create, rotate and delete secret values in this
   * backend. `true` requires `set` AND `delete`; `false` is a read-through
   * backend (Vault) whose values are managed in the external store.
   */
  write: boolean;
  /**
   * Whether this is the platform default: the backend used when none is chosen
   * and for platform-internal secrets. At most one backend may declare it and
   * it MUST be writable.
   */
  isDefault: boolean;
  /** Whether `get` reports a `version` for the value it returns. */
  versions: boolean;
  /** Whether values can be rotated by the backend itself (dynamic secrets). */
  rotate: boolean;
};

/** The value of one secret as a backend resolves it. Service-internal: never crosses to a browser. */
export interface SecretValue {
  value: string;
  /** The backend's version of the value (KV v2 version, revision), when it has one. */
  version?: string;
  /** When the value stops being valid (a lease or TTL), when it expires. */
  expiresAt?: Date;
}

/** One page of secret metadata. */
export interface SecretMetadataPage {
  items: SecretMetadata[];
  /** Pass it back as `cursor` for the next page; absent on the last page. */
  nextCursor?: string;
}

/**
 * The connection config of an externally-configured backend: its form (served
 * as JSON Schema, the same fields for the settings page and agents) and its
 * own storage. Secret fields of the form (`field.secret`) are write-only:
 * encrypted at rest by the backend, never returned.
 */
export interface SecretBackendConnection {
  /**
   * The connection form. Labels, sections and the credential as `field.secret`.
   * Mark every field that decides where the credential goes with `destination:
   * true` (the address, the auth method): when one changes, the host asks for
   * the credential again instead of using the stored one.
   */
  form: FormDefinition;
  /**
   * Persist a config the host already validated against {@link form}. A
   * secret field that is absent from `values` keeps its stored value; one
   * named in `clearSecrets` is removed.
   */
  configure(input: {
    values: Record<string, unknown>;
    clearSecrets: string[];
  }): Promise<void>;
  /** The stored config without secret values, or undefined when never set. */
  load(): Promise<SecretsBackendConfigValues | undefined>;
  /**
   * Test a DRAFT config without saving it (a secret field absent from
   * `values` uses the stored one). Optional: without it a draft is only
   * validated.
   */
  testConnection?(input: {
    values: Record<string, unknown>;
  }): Promise<ConnectionTestOutcome>;
}

/**
 * A pluggable secret store, a {@link RegistryDefinition} without a `config`:
 * `label`, `description` and `icon` are what people see. A backend that has a
 * connection stores it itself, through {@link SecretBackendConnection}, so the
 * host never reads its shape.
 *
 * Built-ins: `secrets-backend-local` (the default, AES-256-GCM in the
 * `secrets` table) and `secrets-backend-vault` (read-through HashiCorp Vault).
 * The active backend is config-selected by id; the one declaring
 * `capabilities.isDefault` is used when nothing is chosen.
 *
 * `id` is PERSISTED (the active backend is stored by it) and qualified with the
 * contributing plugin: `<pluginId>.<localId>`, for example
 * `secrets-backend-local.local`. The registry rejects an id outside the
 * contributing plugin's namespace and a duplicate id (naming both plugins).
 *
 * `list` returns metadata only and NEVER values. `get` resolves a single value
 * and is service-internal: its result must not cross to a browser.
 */
export interface SecretBackend extends Omit<
  RegistryDefinition<unknown, SecretBackendCapabilities>,
  "config"
> {
  /** Declared capabilities; required so the platform never infers them. */
  capabilities: SecretBackendCapabilities;

  /** Resolve a single secret by name, or undefined when it does not exist. */
  get(input: {
    name: string;
    signal?: AbortSignal;
  }): Promise<SecretValue | undefined>;

  /** Create or rotate a secret value. Present exactly when `capabilities.write`. */
  set?(input: {
    name: string;
    value: string;
    description?: string;
    createdBy?: string;
  }): Promise<void>;

  /** Delete a secret by name. Idempotent. Present exactly when `capabilities.write`. */
  delete?(input: { name: string }): Promise<void>;

  /**
   * Metadata of the secrets this backend holds, one page at a time (a Vault
   * mount can hold thousands of keys). NEVER returns values.
   */
  list(input: {
    cursor?: string;
    limit: number;
    signal?: AbortSignal;
  }): Promise<SecretMetadataPage>;

  /**
   * Validate connectivity and auth. Returns status only and NEVER a secret
   * value. Optional: a backend that needs no external connectivity (local) is
   * treated as always ok.
   */
  testConnection?(): Promise<ConnectionTestOutcome>;

  /**
   * The connection config of an externally-configured backend. Omitted by a
   * backend with nothing to configure (the local store).
   */
  connection?: SecretBackendConnection;

  /**
   * Release what the backend holds (cached sessions, timers, pools). Called
   * when the contributing plugin is uninstalled.
   */
  dispose?(): Promise<void> | void;
}

/**
 * Extension point a secret-backend plugin registers its backend with. The
 * registration is bound to the calling plugin.
 */
export interface SecretBackendExtensionPoint {
  register(backend: SecretBackend): void;
}

/**
 * Register a secret backend (built-in encrypted store, Vault, ...) that
 * resolves secret values. A secret-backend plugin depends on this package
 * only, never on `@checkstack/secrets-backend`.
 */
export const secretBackendExtensionPoint =
createExtensionPoint<SecretBackendExtensionPoint>({
    plugin: pluginMetadata,
    id: "backend",
    contributions: { register: { ids: "qualified" } },
    description: "Register a secret backend (built-in encrypted store, Vault, ...) that resolves secret values.",
    since: "1.0.0",
  });
