import { createOwnedRegistry } from "@checkstack/backend-api";
import { topLevelSecretFields } from "@checkstack/common";
import type { SecretBackend } from "@checkstack/secrets-backend-api";

/**
 * Collects every registered {@link SecretBackend} (one per backend plugin) and
 * resolves the active one by id. Built on `createOwnedRegistry`: ids are
 * verified to carry the contributing plugin's namespace, a duplicate id throws
 * naming both plugins, and an uninstalled plugin's backend is removed and
 * disposed.
 */
export interface SecretBackendRegistry {
  register(args: {
    backend: SecretBackend;
    /** The contributing plugin. */
    owner: { pluginId: string };
  }): void;
  /** All registered backend ids (for the admin backend selector). */
  ids(): string[];
  /** Every registered backend, in registration order. */
  list(): SecretBackend[];
  has(id: string): boolean;
  /** Resolve a specific backend by id. Throws if not registered. */
  get(id: string): SecretBackend;
  /**
   * The backend that declares `capabilities.isDefault`: used when no backend is
   * chosen and for platform-internal secrets. Throws when none is registered.
   */
  getDefault(): SecretBackend;
  /** The default backend's id, or undefined when none is registered. */
  defaultId(): string | undefined;
}

/** Every declared-capability problem of a backend, for the registration check. */
function capabilityProblems({ backend }: { backend: SecretBackend }): string[] {
  const problems: string[] = [];
  const { capabilities } = backend;
  const hasSet = typeof backend.set === "function";
  const hasDelete = typeof backend.delete === "function";
  if (capabilities.write && !(hasSet && hasDelete)) {
    problems.push(
      "declares capabilities.write but does not implement both set and delete",
    );
  }
  if (!capabilities.write && (hasSet || hasDelete)) {
    problems.push(
      "implements set or delete but does not declare capabilities.write",
    );
  }
  if (capabilities.isDefault && !capabilities.write) {
    problems.push(
      "declares capabilities.isDefault but is read-only (the default backend holds the platform-internal secrets)",
    );
  }
  return problems;
}

export function createSecretBackendRegistry(): SecretBackendRegistry {
  const backends = createOwnedRegistry<SecretBackend>({
    name: "secrets.backend",
    idMode: "verify",
    validate: ({ definition, id, owner }) => {
      const problems = capabilityProblems({ backend: definition });
      if (definition.connection) {
        topLevelSecretFields({
          schema: definition.connection.form.schema,
          label: `Plugin '${owner.pluginId}': secret backend "${id}"`,
        });
      }
      if (problems.length > 0) {
        throw new Error(
          `Plugin '${owner.pluginId}': secret backend "${id}" ${problems.join("; ")}.`,
        );
      }
      if (definition.capabilities.isDefault) {
        const existing = backends
          .entries()
          .find((entry) => entry.definition.capabilities.isDefault);
        if (existing) {
          throw new Error(
            `Plugin '${owner.pluginId}': secret backend "${id}" declares capabilities.isDefault, ` +
              `but plugin '${existing.ownerPluginId}' already registered the default backend "${existing.id}". ` +
              `Only one backend may be the default.`,
          );
        }
      }
    },
    onRemoved: ({ definition }) => {
      void Promise.resolve()
        .then(() => definition.dispose?.())
        .catch(() => {
          // A failing dispose of an uninstalled plugin's backend must not block uninstall.
        });
    },
  });

  return {
    register({ backend, owner }) {
      backends.register({ owner, definition: backend });
    },

    ids() {
      return backends.ids();
    },

    list() {
      return backends.list();
    },

    has(id) {
      return backends.has(id);
    },

    get(id) {
      const backend = backends.get(id);
      if (!backend) {
        throw new Error(
          `Secret backend "${id}" is not registered. Available: ${
            backends.ids().join(", ") || "(none)"
          }`,
        );
      }
      return backend;
    },

    getDefault() {
      const entry = backends
        .entries()
        .find((candidate) => candidate.definition.capabilities.isDefault);
      if (!entry) {
        throw new Error(
          "No default secret backend is registered. Install a secret backend plugin that declares capabilities.isDefault (secrets-backend-local).",
        );
      }
      return entry.definition;
    },

    defaultId() {
      return backends
        .entries()
        .find((entry) => entry.definition.capabilities.isDefault)?.id;
    },
  };
}
