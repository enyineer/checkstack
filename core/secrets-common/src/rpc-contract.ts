import { createClientDefinition, proc } from "@checkstack/common";
import { z } from "zod";
import { pluginMetadata } from "./plugin-metadata";
import { secretsAccess } from "./access";
import { secretNameSchema } from "./secret-field";
import { secretMetadataSchema } from "./metadata";
import {
  backendConfigDtoSchema,
  setBackendConfigInputSchema,
  testBackendResultSchema,
} from "./backend-config";

/**
 * Secrets platform RPC contract.
 *
 * Hard rule: NO endpoint ever returns a secret VALUE to a browser client.
 * `listSecrets` returns metadata only (`hasValue`, never the value);
 * `listSecretNames` returns names only. Resolution to values is a
 * service-typed, internal `secretResolverRef` method, not part of this
 * contract.
 */
export const secretsContract = {
  /** List secrets as metadata only (names, descriptions, `hasValue`). */
  listSecrets: proc({
    ai: {
      effect: "read",
      description:
        "List secrets as metadata only: name, description, backend and whether a value is stored. Never returns values.",
    },
    operationType: "query",
    userType: "authenticated",
    access: [secretsAccess.secret.read],
  }).output(z.array(secretMetadataSchema)),

  /**
   * List secret names only. Used by the editor `${{ secrets.* }}`
   * autocomplete and the secret→env mapping UI. Never returns values.
   */
  listSecretNames: proc({
    ai: {
      effect: "read",
      description:
        "List just the names of the secrets, for use in secret references. Never returns values.",
    },
    operationType: "query",
    userType: "authenticated",
    access: [secretsAccess.secret.read],
  }).output(z.array(z.string())),

  /**
   * Create or rotate a secret. Write-only: the value is accepted as input
   * and stored encrypted; it is never returned by any endpoint. If a
   * secret with `name` already exists its value is rotated.
   */
  setSecret: proc({
    ai: {
      effect: "mutate",
      description:
        "Create a secret, or rotate its value if the name already exists. The value is stored encrypted and is never returned by any tool.",
    },
    operationType: "mutation",
    userType: "authenticated",
    access: [secretsAccess.secret.manage],
  })
    .input(
      z.object({
        name: secretNameSchema,
        value: z.string().min(1),
        description: z.string().optional(),
      }),
    )
    .output(z.object({ id: z.string(), name: z.string() })),

  /** Delete a secret by name. */
  deleteSecret: proc({
    ai: {
      effect: "destructive",
      description:
        "Delete a secret by name. Anything referencing it will fail to resolve. Find names with {{tool:secrets.listSecretNames}}.",
    },
    operationType: "mutation",
    userType: "authenticated",
    access: [secretsAccess.secret.manage],
  })
    .route({ method: "DELETE" })
    .input(z.object({ name: secretNameSchema }))
    .output(z.object({ success: z.boolean() })),

  /**
   * Active backend configuration (metadata only). Never returns backend
   * auth credentials or any secret value.
   */
  getBackendConfig: proc({
    ai: {
      effect: "read",
      description:
        "Get which secrets backend is active (local or Vault), which are available, and whether secrets are writable. Contains no credentials.",
    },
    operationType: "query",
    userType: "authenticated",
    access: [secretsAccess.secret.read],
  }).output(backendConfigDtoSchema),

  /**
   * Select the active backend and (for Vault) configure the connection.
   * The Vault auth credential is write-only — accepted here, stored
   * encrypted, never returned. `manage`-gated.
   */
  setBackendConfig: proc({
    ai: {
      effect: "mutate",
      description:
        "Select the active secrets backend and, for Vault, its connection settings. The Vault credential is write-only. Read the current setup with {{tool:secrets.getBackendConfig}} first.",
    },
    operationType: "mutation",
    userType: "authenticated",
    access: [secretsAccess.secret.manage],
  })
    .input(setBackendConfigInputSchema)
    .output(z.object({ success: z.boolean() })),

  /**
   * Validate connectivity / auth for a backend (the active one, or the id
   * given). Returns status only — never a secret value.
   */
  testBackend: proc({
    ai: {
      effect: "read",
      description:
        "Check connectivity and authentication for a secrets backend (the active one by default). Returns status only; changes nothing.",
    },
    operationType: "mutation",
    userType: "authenticated",
    access: [secretsAccess.secret.manage],
  })
    .input(z.object({ backend: z.string().optional() }))
    .output(testBackendResultSchema),
};

export type SecretsContract = typeof secretsContract;

/** Type-safe client definition for `forPlugin` usage. */
export const SecretsApi = createClientDefinition(secretsContract, pluginMetadata);
