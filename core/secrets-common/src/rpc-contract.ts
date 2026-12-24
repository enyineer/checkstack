import { connectionTestResultSchema, createClientDefinition, proc,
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
  testBackendInputSchema,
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
 * `type-scoped` (the default global read rule OR any team grant), and the
 * backend configuration stays deliberately global (`global: true`).
 */
/** Upper bound of one secret value (certificates and key files fit). */
const SECRET_VALUE_MAX_LENGTH = 65_536;

export const secretsContract = {
  /** List secrets as metadata only (names, descriptions, rotation state). */
  listSecrets: proc({
    ai: {
      label: "List secrets",
      effect: "read",
      description:
        "List secrets as metadata only: name, description, backend, whether a value is stored, and how often its value should be replaced, with the status (none, ok, due, overdue, unknown). Never returns values.",
    },
    userType: "authenticated",
    access: [secretsAccess.secret.read],
    instanceAccess: { by: "type" },
  }).output(z.array(secretListItemSchema)),

  /**
   * List secret names only. Used by the editor `${{ secrets.* }}`
   * autocomplete and the secret→env mapping UI. Never returns values.
   */
  listSecretNames: proc({
    ai: {
      label: "List secret names",
      effect: "read",
      description:
        "List just the names of the secrets, for use in secret references. Never returns values.",
    },
    userType: "authenticated",
    access: [secretsAccess.secret.read],
    instanceAccess: { by: "type" },
  }).output(z.array(z.string())),

  /**
   * Where secrets are referenced: health checks, automations, integrations,
   * GitOps entities, telemetry sources. One call for every name (no per-row
   * N+1). References in objects the caller cannot read are only counted.
   */
  getSecretUsage: proc({
    ai: {
      label: "Get secret usage",
      effect: "read",
      description:
        "List where secrets are used: health checks, automations, integrations, telemetry sources and GitOps entities that reference each secret name with ${{ secrets.NAME }}. Check this before replacing or deleting a secret. Omit secretNames for every secret. References in objects you cannot see are only counted in hiddenCounts.",
    },
    userType: "authenticated",
    access: [secretsAccess.secret.read],
    instanceAccess: { by: "type" },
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
    docs: {
      summary: "Create a new named secret",
      sideEffects: [
        "Stores the value in the active secrets backend and, with `rotateEveryDays`, how often to replace it.",
        "Fires the secrets-changed hook, so GitOps re-reconciles entities that reference the secret.",
      ],
      notes: [
        "The value is write-only and is never returned by any read.",
      ],
      errors: [
        { code: "CONFLICT", when: "A secret with this name already exists; use `setSecret` to replace its value." },
      ],
      idempotent: false,
    },
    ai: {
      label: "Create secret",
      effect: "mutate",
      description:
        "Create a new secret, optionally owned by a team (teamId) and with how often its value should be replaced (rotateEveryDays). Fails if the name exists; replace the value of an existing secret with {{tool:secrets.setSecret}}. The value is stored encrypted and is never returned by any tool.",
    },
    userType: "authenticated",
    access: [secretsAccess.secret.manage],
    instanceAccess: { by: "create", teamIdParam: "teamId", idField: "name" },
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
          .describe("How often the value should be replaced, in days; null or omitted for no schedule."),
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
    docs: {
      summary: "Set or replace the value of a secret by name",
      sideEffects: [
        "Creates the secret or overwrites its value in the active secrets backend.",
        "Fires the secrets-changed hook, so GitOps re-reconciles entities that reference the secret.",
      ],
      notes: [
        "The value is write-only and is never returned by any read.",
        "Run `markSecretRotated` after you replaced the value outside Checkstack, so its due date starts again.",
      ],
      idempotent: true,
    },
    ai: {
      label: "Replace secret value",
      effect: "mutate",
      description:
        "Replace a secret's value (or, with global secret management, create it if the name does not exist). Check {{tool:secrets.getSecretUsage}} first to know what the new value affects. The value is stored encrypted and is never returned by any tool.",
    },
    userType: "authenticated",
    access: [secretsAccess.secret.manage],
    instanceAccess: { by: "id", idParam: "name" },
  })
    .input(
      z.object({
        name: secretNameSchema.describe("Name of the secret to create or replace."),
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
    docs: {
      summary: "Set how often a secret should be replaced",
      sideEffects: [
        "Stores the interval used for the due and overdue signs.",
      ],
      errors: [
        { code: "NOT_FOUND", when: "No secret has this name." },
      ],
      idempotent: true,
    },
    ai: {
      label: "Set replacement schedule",
      effect: "mutate",
      description:
        "Set or clear how often a secret's value should be replaced (rotateEveryDays, null to clear). Never touches the value. Find names with {{tool:secrets.listSecrets}}.",
    },
    userType: "authenticated",
    access: [secretsAccess.secret.manage],
    instanceAccess: { by: "id", idParam: "name" },
  })
    .route({ method: "PATCH" })
    .input(
      z.object({
        name: secretNameSchema.describe("Name of the secret."),
        rotateEveryDays: rotateEveryDaysSchema.describe(
          "How often the value should be replaced, in days; null for no schedule.",
        ),
      }),
    )
    .output(z.object({ success: z.boolean() })),

  /**
   * Record that a secret was rotated OUTSIDE Checkstack (read-through
   * backends, where values change in the external store).
   * Stamps Checkstack's `rotatedAt` to now; never touches the value.
   */
  markSecretRotated: proc({
    docs: {
      summary: "Record that a secret was just replaced",
      sideEffects: [
        "Stores the current time as the secret's last replacement, which resets its due date.",
      ],
      notes: [
        "Does not change the secret value; use `setSecret` for that.",
      ],
      errors: [
        { code: "NOT_FOUND", when: "No secret has this name." },
      ],
      idempotent: false,
    },
    ai: {
      label: "Mark secret as replaced",
      effect: "mutate",
      description:
        "Record that the value of a secret was replaced outside Checkstack (for example directly in an external secret store), so its age counts from now. Use only after the value was actually changed in the external store.",
    },
    userType: "authenticated",
    access: [secretsAccess.secret.manage],
    instanceAccess: { by: "id", idParam: "name" },
  })
    .input(z.object({ name: secretNameSchema.describe("Name of the secret.") }))
    .output(z.object({ rotatedAt: z.date() })),

  /**
   * Delete a secret by name. BREAKING: a secret that is still referenced
   * (visible OR hidden references) is rejected with CONFLICT unless
   * `force: true`.
   */
  deleteSecret: proc({
    docs: {
      summary: "Delete a secret",
      sideEffects: [
        "Removes the secret from the active backend and fires the secrets-changed hook.",
      ],
      notes: [
        "Refused with CONFLICT while health checks, automations or other entities still reference it, unless `force` is true. Check usage with `secrets.getSecretUsage`.",
      ],
      errors: [
        { code: "CONFLICT", when: "The secret is still referenced (or usage could not be checked) and `force` is not set." },
      ],
      idempotent: true,
    },
    ai: {
      label: "Delete secret",
      effect: "destructive",
      description:
        "Delete a secret by name. Refused while anything still references it (see {{tool:secrets.getSecretUsage}}) unless force is true; with force, everything referencing it fails to resolve. Find names with {{tool:secrets.listSecretNames}}.",
    },
    userType: "authenticated",
    access: [secretsAccess.secret.manage],
    instanceAccess: { by: "id", idParam: "name" },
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
      label: "See where secrets are kept",
      effect: "read",
      description:
        "Get which secrets backend is active, every available backend with the JSON Schema of its connection config, whether secrets are writable, the stored connection values (managers only, never credentials) and the result of the last connectivity check.",
    },
    userType: "authenticated",
    access: [secretsAccess.secret.read],
    instanceAccess: { by: "type" },
  }).output(backendConfigDtoSchema),

  /**
   * Select the active backend and configure its connection. Secret fields
   * are write-only: accepted here, stored encrypted, never returned.
   * Platform-wide, so global manage only.
   */
  setBackendConfig: proc({
    docs: {
      summary: "Choose and configure the secrets backend",
      sideEffects: [
        "Configures the target backend first (its connection settings and credentials), then makes it the active one.",
      ],
      notes: [
        "Existing secrets are not migrated between backends.",
        "Run `testBackend` to check connectivity afterwards.",
      ],
      errors: [
        { code: "BAD_REQUEST", when: "The backend is not registered, cannot be configured, or the config is invalid (every issue is listed with its field)." },
      ],
      idempotent: true,
    },
    ai: {
      label: "Change where secrets are kept",
      effect: "mutate",
      description:
        "Select the active secrets backend and set its connection config. Read the backends, their config schema and the current setup with {{tool:secrets.getBackendConfig}} first, and check a draft with {{tool:secrets.testBackend}}. Credentials are write-only.",
      preview: {
        summary: "Keep secrets in {input.activeBackend}.",
      },
    },
    userType: "authenticated",
    access: [secretsAccess.secret.manage],
    instanceAccess: { by: "global" },
  })
    .input(setBackendConfigInputSchema)
    .output(z.object({ success: z.boolean() })),

  /**
   * Validate connectivity / auth for a backend (the active one, or the id
   * given). Returns status only — never a secret value. The result for the
   * active backend is recorded as `getBackendConfig.lastCheck`.
   */
  testBackend: proc({
    docs: {
      summary: "Check connectivity of a secrets backend",
      sideEffects: [
        "Records the check result (ok, time, message) so the settings page can show the last check.",
      ],
      notes: [
        "Defaults to the active backend. A backend with no external connectivity always reports ok.",
        "With `config` it is a dry run of a draft: the draft is validated (every issue with its field) and, when the backend can, connected to; nothing is saved and the last check is not recorded.",
      ],
      idempotent: true,
    },
    ai: {
      label: "Test the store for secrets",
      effect: "read",
      description:
        "Check connectivity and authentication for a secrets backend (the active one by default). Returns status only and records it as the last check. Pass a draft `config` to validate and test it before saving with {{tool:secrets.setBackendConfig}}.",
    },
    operationType: "mutation",
    userType: "authenticated",
    access: [secretsAccess.secret.manage],
    instanceAccess: { by: "global" },
  })
    .input(testBackendInputSchema)
    .output(connectionTestResultSchema),
};

/** Type-safe client definition for `forPlugin` usage. */
export const SecretsApi = createClientDefinition({ plugin: pluginMetadata, contract: secretsContract });
