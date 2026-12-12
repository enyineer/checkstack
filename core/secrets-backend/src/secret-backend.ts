import { createExtensionPoint } from "@checkstack/backend-api";
import type { FormDefinition } from "@checkstack/common";
import type {
  SecretMetadata,
  SecretsBackendConfigValues,
} from "@checkstack/secrets-common";

/**
 * The connection config of an externally-configured backend: its form (served
 * as JSON Schema, the same fields for the settings page and agents) and its
 * own storage. Secret fields of the form (`field.secret`) are write-only:
 * encrypted at rest by the backend, never returned.
 */
export interface SecretBackendConfig {
  /** The connection form. Labels, sections and the credential as `field.secret`. */
  form: FormDefinition;
  /**
   * Persist a config the host already validated against {@link form}. A
   * secret field that is absent from `values` keeps its stored value; one
   * named in `clearSecrets` is removed.
   */
  configure(input: { values: Record<string, unknown>; clearSecrets: string[] }): Promise<void>;
  /** The stored config without secret values, or undefined when never set. */
  load(): Promise<SecretsBackendConfigValues | undefined>;
  /**
   * Test a DRAFT config without saving it (a secret field absent from
   * `values` uses the stored one). Optional: without it a draft is only
   * validated.
   */
  testDraft?(input: { values: Record<string, unknown> }): Promise<{ ok: boolean; message: string }>;
}

/**
 * A pluggable secret store. Built-ins: `secrets-backend-local` (default,
 * AES-256-GCM in the `secrets` table) and `secrets-backend-vault` (Phase
 * 4). The active backend is config-selected; local is the default when no
 * external backend is configured.
 *
 * `list` returns metadata only and NEVER values. `get` resolves a single
 * value and is service-internal — its result must not cross to a browser.
 * Read-through backends (Vault) implement only `get`/`list`; the local
 * backend additionally implements `set`/`delete`.
 */
export interface SecretBackend {
  /** Stable backend id recorded in `secrets.backend`. */
  readonly id: string;

  /** Name people read, e.g. "Local encrypted store". */
  readonly label: string;

  /** One line on what the backend is, shown under the selector. */
  readonly description?: string;

  /** Resolve a single secret value by name, or undefined if absent. */
  get(input: { name: string }): Promise<string | undefined>;

  /** Create or rotate a secret value. Local backend only. */
  set?(input: {
    name: string;
    value: string;
    description?: string;
    createdBy?: string;
  }): Promise<void>;

  /** Delete a secret by name. Local backend only. Idempotent. */
  delete?(input: { name: string }): Promise<void>;

  /** Metadata for every secret this backend holds. NEVER returns values. */
  list(): Promise<SecretMetadata[]>;

  /**
   * Validate connectivity / auth for this backend. Returns status only and
   * NEVER a secret value. Optional — a backend that needs no external
   * connectivity (e.g. local) may omit it (treated as always-ok).
   */
  test?(): Promise<{ ok: boolean; message: string }>;

  /**
   * The connection config of an externally-configured backend. Omitted by a
   * backend with nothing to configure (the local store).
   */
  readonly config?: SecretBackendConfig;
}

/**
 * Whether a backend accepts secret-value writes (create / rotate / delete)
 * from the admin UI. True only when it implements BOTH `set` and `delete`;
 * read-through backends (e.g. Vault) implement neither, so this is `false`
 * and the UI hides its write controls. Capability boolean only — leaks
 * nothing sensitive.
 */
export function isBackendWritable({
  backend,
}: {
  backend: Pick<SecretBackend, "set" | "delete">;
}): boolean {
  return typeof backend.set === "function" && typeof backend.delete === "function";
}

/**
 * Extension point a secret-backend plugin registers its implementation
 * with. The active backend is selected via config; the resolver resolves
 * the registered backend by id.
 */
export interface SecretBackendExtensionPoint {
  register(backend: SecretBackend): void;
}

/**
 * Register a secret backend (built-in encrypted store, Vault, ...) that
 * resolves secret values.
 */
export const secretBackendExtensionPoint =
  createExtensionPoint<SecretBackendExtensionPoint>(
    "secrets.backend",
  );
