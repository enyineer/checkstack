import type { z } from "zod";

/**
 * The ONE secrets facade, `coreServices.secrets`. A plugin that needs a secret
 * value at run time (resolve a `${{ secrets.NAME }}` reference, inject a run's
 * secret env, read or write a platform-internal credential) depends on this and
 * nothing else; the secrets plugin provides it.
 *
 * Declaring a secret field is separate and always the same: `secret()` in the
 * config schema. The framework picks how it is stored from where the schema is
 * registered (in place for settings, extracted for registry configs).
 *
 * Every method here returns secret VALUES: backend-only, never expose it to a
 * browser, and pass output produced from it through the masking context.
 */

/**
 * Run-scoped masking context: holds the resolved secret VALUES of one run and
 * redacts them from output before it is persisted or returned.
 */
export interface SecretMaskingContext {
  /** Number of distinct values held (for diagnostics, never the values). */
  readonly size: number;
  /** Redact every literal occurrence of a held value in `text`. */
  maskText(text: string): string;
  /** Recursively redact held values in a JSON-like payload (keys + leaves). */
  maskDeep(value: unknown): unknown;
}

/** Masks nothing: for a run that resolved no secrets. */
export const EMPTY_MASKING_CONTEXT: SecretMaskingContext = {
  size: 0,
  maskText: (text) => text,
  maskDeep: (value) => value,
};

/** Result of schema-driven secret resolution. */
export interface SecretResolutionResult<T> {
  /** The value with its secret fields resolved. */
  resolved: T;
  /**
   * Warnings for `${{ secrets.NAME }}` templates found in fields that are NOT
   * declared `secret()`: those are never resolved.
   */
  warnings: string[];
}

/** Resolves `${{ secrets.NAME }}` references against the active backend. */
export interface SecretResolverService {
  /** Resolve a single secret value by name. Throws if not found. */
  resolveSecret(input: { name: string }): Promise<string>;

  /**
   * Resolve `${{ secrets.NAME }}` templates in the `secret()` fields of
   * `value`, per `schema`.
   */
  resolveBySchema<T>(input: {
    value: T;
    schema: z.ZodTypeAny;
  }): Promise<SecretResolutionResult<T>>;

  /**
   * Resolve a consumer's least-privilege secret to env allowlist into the
   * concrete env vars for a run, plus a run-scoped masking context. Throws when
   * any referenced secret is missing (the run must fail clearly).
   */
  resolveForRun(input: {
    secretEnv: Record<string, string>;
  }): Promise<{ env: Record<string, string>; masking: SecretMaskingContext }>;
}

/**
 * Platform-internal secrets (a registry token, extracted connection
 * credentials). Always on the local backend, hidden from the Secrets UI.
 */
export interface InternalSecretsService {
  /** Store / rotate an internal secret value under `namespace:key...`. */
  set(input: { parts: string[]; value: string }): Promise<void>;
  /** Resolve an internal secret value, or undefined if absent. */
  get(input: { parts: string[] }): Promise<string | undefined>;
  /** Delete an internal secret. Idempotent. */
  delete(input: { parts: string[] }): Promise<void>;
}

/** The `coreServices.secrets` facade. */
export interface SecretsService {
  resolver: SecretResolverService;
  internal: InternalSecretsService;
}
