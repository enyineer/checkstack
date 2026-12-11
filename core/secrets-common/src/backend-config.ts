import { z } from "zod";
import { defineConfigRegistry, registryConfig } from "@checkstack/common";

/**
 * The registry of secrets backends (the local encrypted store, external
 * stores contributed by plugins). Each configurable backend contributes its
 * config form through `secretBackendExtensionPoint` (secrets-backend);
 * `getBackendConfig` serves the forms as JSON Schema so the settings page and
 * agents render and validate the same fields.
 */
export const secretsBackendRegistry = defineConfigRegistry({
  id: "secrets.backends",
  label: "Secrets backend",
});

/** One registered backend as the settings page and agents see it. */
export const secretsBackendInfoSchema = z.object({
  id: z.string().max(100).describe("Backend id, passed as `activeBackend`."),
  label: z.string().max(200).describe("Name people read."),
  description: z.string().max(2000).optional(),
  /** Whether secret values can be created, rotated and deleted from Checkstack. */
  writable: z.boolean(),
  /**
   * Whether the backend is ready to use: true for a backend with nothing to
   * configure, otherwise whether a connection config is stored. Never says
   * more than that (the values are manager-only, in `configs`).
   */
  configured: z.boolean(),
  /**
   * JSON Schema of the backend's connection config, or absent for a backend
   * with nothing to configure (the local store).
   */
  configSchema: z.record(z.string(), z.unknown()).optional(),
});
export type SecretsBackendInfo = z.infer<typeof secretsBackendInfoSchema>;

/**
 * The stored connection config of one backend, as a manager sees it: every
 * non-secret value, plus the names of secret fields that hold a stored value.
 * NEVER carries a secret value.
 */
export const secretsBackendConfigValuesSchema = z.object({
  values: z.record(z.string(), z.unknown()),
  storedSecretFields: z.array(z.string()),
});
export type SecretsBackendConfigValues = z.infer<typeof secretsBackendConfigValuesSchema>;

/**
 * Backend configuration as exposed to the browser: the active backend, every
 * registered backend with its config form, whether the active backend accepts
 * writes, and (for managers) each configured backend's stored connection
 * values. NEVER carries a credential or any secret value.
 */
export const backendConfigDtoSchema = z.object({
  activeBackend: z.string(),
  backends: z.array(secretsBackendInfoSchema),
  /**
   * Whether the active backend supports creating, rotating, and deleting
   * secret values from this UI. Read-through backends report `false`: secret
   * values are managed in the external store, so the UI hides its write
   * controls.
   */
  writable: z.boolean(),
  /**
   * Stored connection values per configurable backend id. Only managers
   * (`secrets.secret.manage`) receive it: the connection details are
   * infrastructure reconnaissance.
   */
  configs: z.record(z.string(), secretsBackendConfigValuesSchema).optional(),
  /**
   * Result of the most recent `testBackend` run against the ACTIVE backend,
   * persisted in shared storage so every pod reports the same "checked 2 min
   * ago". Absent until the active backend has been tested once.
   */
  lastCheck: z
    .object({
      ok: z.boolean(),
      checkedAt: z.coerce.date(),
      message: z.string().optional(),
    })
    .optional(),
});
export type BackendConfigDto = z.infer<typeof backendConfigDtoSchema>;

/**
 * Input for `setBackendConfig`. Secret fields of `config` are write-only: an
 * omitted secret keeps the stored value, the form's clear sentinel removes it.
 */
export const setBackendConfigInputSchema = z.object({
  activeBackend: z
    .string()
    .min(1)
    .max(100)
    .describe("Id of the secrets backend to activate, from the backends list of the backend config."),
  config: registryConfig({
    registry: secretsBackendRegistry,
    typeField: "activeBackend",
    secretsKept: true,
  })
    .optional()
    .describe(
      "The backend's whole connection config (the fields of its configSchema). Required the first time a configurable backend is activated; omit it to switch without changing the stored config. Omit a secret field to keep its stored value.",
    ),
});
export type SetBackendConfigInput = z.infer<typeof setBackendConfigInputSchema>;

/**
 * Input for `testBackend`. With `config` it is a dry run: the draft is
 * validated against the backend's form and, when the backend can, its
 * connection is tested with the draft, without saving anything.
 */
export const testBackendInputSchema = z
  .object({
    backend: z
      .string()
      .min(1)
      .max(100)
      .optional()
      .describe("Backend id to test. Defaults to the active backend."),
    config: registryConfig({
      registry: secretsBackendRegistry,
      typeField: "backend",
      secretsKept: true,
    })
      .optional()
      .describe(
        "A draft connection config to check instead of the stored one (nothing is saved). Needs `backend`. Omit a secret field to use its stored value.",
      ),
  })
  .refine((input) => input.config === undefined || input.backend !== undefined, {
    message: "Name the backend the draft config is for.",
    path: ["backend"],
  });
export type TestBackendInput = z.infer<typeof testBackendInputSchema>;

/** Result of `testBackend`: status only, never a secret value. */
export const testBackendResultSchema = z.object({
  ok: z.boolean(),
  /** Human-readable detail (auth failure reason, etc.). Never a value. */
  message: z.string(),
});
export type TestBackendResult = z.infer<typeof testBackendResultSchema>;
