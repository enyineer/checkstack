import { createClientDefinition, proc,
  ResourceIdSchema,
} from "@checkstack/common";
import { z } from "zod";
import { pluginMetadata } from "./plugin-metadata";
import { secretsAccess, secretsResourceTypes } from "./access";
import { secretNameSchema } from "./secret-field";
import { secretListItemSchema } from "./metadata";
import { rotateEveryDaysSchema } from "./rotation";
import { secretUsageSchema } from "./usage";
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
 *
 * Team scoping (`.claude/rules/rlac.md`): a secret is the team-scopable
 * resource `secrets.secret`, keyed by its NAME. Every write procedure declares
 * one instanceAccess mode: `createSecret` writes the owning-team grant,
 * per-secret writes use `idParam: "name"`, the list/usage reads are
 * `typeScoped` (the default global read rule OR any team grant), and the
 * backend configuration stays deliberately global (`global: true`).
 */
/** Upper bound of one secret value (certificates and key files fit). */
const SECRET_VALUE_MAX_LENGTH = 65_536;

export const secretsContract = {
  /** List secrets as metadata only (names, descriptions, rotation state). */
  listSecrets: proc({
    ai: {
      effect: "read",
      description:
        "List secrets as metadata only: name, description, backend, whether a value is stored, and the rotation policy and status (none, ok, due, overdue, unknown). Never returns values.",
    },
    operationType: "query",
    userType: "authenticated",
    access: [secretsAccess.secret.read],
    instanceAccess: { typeScoped: {} },
  }).output(z.array(secretListItemSchema)),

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
    instanceAccess: { typeScoped: {} },
  }).output(z.array(z.string())),

  /**
   * Where secrets are referenced: health checks, automations, integrations,
   * GitOps entities, telemetry sources. One call for every name (no per-row
   * N+1). References in objects the caller cannot read are only counted.
   */
  getSecretUsage: proc({
    ai: {
      effect: "read",
      description:
        "List where secrets are used: health checks, automations, integrations, telemetry sources and GitOps entities that reference each secret name with ${{ secrets.NAME }}. Check this before rotating or deleting a secret. Omit secretNames for every secret. References in objects you cannot see are only counted in hiddenCounts.",
    },
    operationType: "query",
    userType: "authenticated",
    access: [secretsAccess.secret.read],
    instanceAccess: { typeScoped: {} },
    accessNote: {
      summary:
        "each contributing plugin names only references in objects the caller " +
        "may read and counts the rest per secret (hiddenCounts), never naming them.",
    },
  })
    .input(
      z
        .object({ secretNames: z.array(secretNameSchema).max(500).optional() })
        .optional(),
    )
    .output(secretUsageSchema),

  /**
   * Create a NEW secret owned by a team. Rejects an existing name (rotate it
   * with `setSecret`). A team member with a create-capability grant passes a
   * `teamId`; the middleware writes that team's owner grant for the name.
   */
  createSecret: proc({
    ai: {
      effect: "mutate",
      description:
        "Create a new secret, optionally owned by a team (teamId) and with a rotation policy (rotateEveryDays). Fails if the name exists; rotate an existing secret with {{tool:secrets.setSecret}}. The value is stored encrypted and is never returned by any tool.",
    },
    operationType: "mutation",
    userType: "authenticated",
    access: [secretsAccess.secret.manage],
    instanceAccess: { create: { teamIdParam: "teamId", idField: "name" } },
  })
    .input(
      z.object({
        name: secretNameSchema.describe("Secret name used in ${{ secrets.NAME }} references."),
        value: z
          .string()
          .min(1)
          .max(SECRET_VALUE_MAX_LENGTH)
          .describe("The secret value. Stored encrypted, never returned."),
        description: z.string().max(500).optional().describe("What the secret is for."),
        rotateEveryDays: rotateEveryDaysSchema
          .optional()
          .describe("Rotation policy in days; null or omitted for none."),
        teamId: ResourceIdSchema
          .optional()
          .describe("Id of the team that owns the secret."),
      }),
    )
    .output(z.object({ id: ResourceIdSchema, name: z.string() })),

  /**
   * Create or rotate a secret. Write-only: the value is accepted as input
   * and stored encrypted; it is never returned by any endpoint. If a
   * secret with `name` already exists its value is rotated (and Checkstack
   * records `rotatedAt`). Team owners may rotate their secrets; creating a
   * new name here needs the global manage rule (team members use
   * `createSecret`).
   */
  setSecret: proc({
    ai: {
      effect: "mutate",
      description:
        "Rotate a secret's value (or, with global secret management, create it if the name does not exist). Check {{tool:secrets.getSecretUsage}} first to know what the rotation affects. The value is stored encrypted and is never returned by any tool.",
    },
    operationType: "mutation",
    userType: "authenticated",
    access: [secretsAccess.secret.manage],
    instanceAccess: { idParam: "name" },
  })
    .input(
      z.object({
        name: secretNameSchema.describe("Name of the secret to create or rotate."),
        value: z
          .string()
          .min(1)
          .max(SECRET_VALUE_MAX_LENGTH)
          .describe("The new secret value. Stored encrypted, never returned."),
        description: z.string().max(500).optional().describe("What the secret is for."),
      }),
    )
    .output(z.object({ id: ResourceIdSchema, name: z.string() })),

  /**
   * Change a secret's rotation policy. Never touches the value.
   */
  updateSecretPolicy: proc({
    ai: {
      effect: "mutate",
      description:
        "Set or clear a secret's rotation policy (rotateEveryDays, null to clear). Never touches the value. Find names with {{tool:secrets.listSecrets}}.",
    },
    operationType: "mutation",
    userType: "authenticated",
    access: [secretsAccess.secret.manage],
    instanceAccess: { idParam: "name" },
  })
    .route({ method: "PATCH" })
    .input(
      z.object({
        name: secretNameSchema.describe("Name of the secret."),
        rotateEveryDays: rotateEveryDaysSchema.describe(
          "Rotation policy in days; null clears the policy.",
        ),
      }),
    )
    .output(z.object({ success: z.boolean() })),

  /**
   * Record that a secret was rotated OUTSIDE Checkstack (read-through
   * backends such as Vault, where values change in the external store).
   * Stamps Checkstack's `rotatedAt` to now; never touches the value.
   */
  markSecretRotated: proc({
    ai: {
      effect: "mutate",
      description:
        "Record that a secret was rotated outside Checkstack (for example directly in Vault), resetting its rotation clock. Use only after the value was actually changed in the external store.",
    },
    operationType: "mutation",
    userType: "authenticated",
    access: [secretsAccess.secret.manage],
    instanceAccess: { idParam: "name" },
  })
    .input(z.object({ name: secretNameSchema.describe("Name of the secret.") }))
    .output(z.object({ rotatedAt: z.date() })),

  /**
   * Delete a secret by name. BREAKING: a secret that is still referenced
   * (visible OR hidden references) is rejected with CONFLICT unless
   * `force: true`.
   */
  deleteSecret: proc({
    ai: {
      effect: "destructive",
      description:
        "Delete a secret by name. Refused while anything still references it (see {{tool:secrets.getSecretUsage}}) unless force is true; with force, everything referencing it fails to resolve. Find names with {{tool:secrets.listSecretNames}}.",
    },
    operationType: "mutation",
    userType: "authenticated",
    access: [secretsAccess.secret.manage],
    instanceAccess: { idParam: "name" },
    deletes: { resourceType: secretsResourceTypes.secret, idParam: "name" },
  })
    .route({ method: "DELETE" })
    .input(
      z.object({
        name: secretNameSchema.describe("Name of the secret to delete."),
        force: z
          .boolean()
          .optional()
          .describe("Delete even while references exist; they stop resolving."),
      }),
    )
    .output(z.object({ success: z.boolean() })),

  /**
   * Active backend configuration (metadata only). Never returns backend
   * auth credentials or any secret value.
   */
  getBackendConfig: proc({
    ai: {
      effect: "read",
      description:
        "Get which secrets backend is active (local or Vault), which are available, whether secrets are writable and the result of the last connectivity check. Contains no credentials.",
    },
    operationType: "query",
    userType: "authenticated",
    access: [secretsAccess.secret.read],
    instanceAccess: { typeScoped: {} },
  }).output(backendConfigDtoSchema),

  /**
   * Select the active backend and (for Vault) configure the connection.
   * The Vault auth credential is write-only — accepted here, stored
   * encrypted, never returned. Platform-wide, so global manage only.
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
    instanceAccess: { global: true },
  })
    .input(setBackendConfigInputSchema)
    .output(z.object({ success: z.boolean() })),

  /**
   * Validate connectivity / auth for a backend (the active one, or the id
   * given). Returns status only — never a secret value. The result for the
   * active backend is recorded as `getBackendConfig.lastCheck`.
   */
  testBackend: proc({
    ai: {
      effect: "read",
      description:
        "Check connectivity and authentication for a secrets backend (the active one by default). Returns status only and records it as the last check.",
    },
    operationType: "mutation",
    userType: "authenticated",
    access: [secretsAccess.secret.manage],
    instanceAccess: { global: true },
  })
    .input(
      z.object({
        backend: z
          .string()
          .min(1)
          .max(100)
          .optional()
          .describe("Backend id to test. Defaults to the active backend."),
      }),
    )
    .output(testBackendResultSchema),
};

export type SecretsContract = typeof secretsContract;

/** Type-safe client definition for `forPlugin` usage. */
export const SecretsApi = createClientDefinition(secretsContract, pluginMetadata);
