import {
  isInternalSecretName,
  MIN_MASKABLE_LENGTH,
  type SecretChangeKind,
  type SecretMetadata,
} from "@checkstack/secrets-common";
import type { OutboxExecutor } from "@checkstack/backend-api";
import type { Logger } from "@checkstack/common";
import type { SecretBackend } from "@checkstack/secrets-backend-api";
import { listAllSecretMetadata } from "./list-all";
import type { SecretsTransaction } from "./policy-store";

/**
 * Cross-plugin secret administration service (exposed via
 * the secrets plugin itself). Lets the secrets router manage secrets through the
 * active backend so there is a SINGLE source of truth — e.g. gitops
 * delegates its legacy secret-management RPCs here instead of writing its
 * own table.
 *
 * `list` returns metadata only (never values). `setSecret` is write-only.
 * No method returns a value.
 */
export interface SecretAdminService {
  list(): Promise<SecretMetadata[]>;
  setSecret(input: {
    name: string;
    value: string;
    description?: string;
    createdBy?: string;
  }): Promise<{ created: boolean }>;
  deleteSecret(input: { name: string }): Promise<void>;
}

/**
 * Side effects that must follow EVERY write, whichever surface (central UI,
 * agent, gitops proxy) made it: stamp Checkstack's rotation record, and on
 * delete drop the secret's policy row and its team grants (so a later secret
 * with the same name never inherits a stale owner). Resolved lazily because
 * the stores only exist after `init`.
 */
export interface SecretWriteLifecycle {
  /**
   * Run `run` in ONE database transaction: the secret's policy/rotation row
   * and its `core.resource.*` outbox event are recorded through the same `tx`.
   */
  transaction<T>(run: (tx: SecretsTransaction) => Promise<T>): Promise<T>;
  /** Stamp the rotation record (DB write; runs on `tx`). */
  afterSet(input: {
    name: string;
    created: boolean;
    tx: SecretsTransaction;
  }): Promise<void>;
  /** Drop the secret's policy row (DB write; runs on `tx`). */
  afterDelete(input: { name: string; tx: SecretsTransaction }): Promise<void>;
  /** Drop the secret's team grants (cross-plugin RPC; runs AFTER commit). */
  afterDeleteCommitted(input: { name: string }): Promise<void>;
}

export function createSecretAdminService({
  getActiveBackend,
  onChanged,
  recordLifecycle,
  logger,
  getLifecycle,
}: {
  getActiveBackend: () => Promise<SecretBackend>;
  /** Announce a committed write on `secrets.secret.changed` (after commit). */
  onChanged: (input: {
    name: string;
    change: SecretChangeKind;
  }) => Promise<void>;
  /**
   * Record the `core.resource.*` lifecycle event THROUGH `tx`, in the same
   * transaction as the policy-row write.
   */
  recordLifecycle: (input: {
    name: string;
    change: SecretChangeKind;
    tx?: OutboxExecutor;
  }) => Promise<void>;
  /**
   * Optional logger so `setSecret` can warn when a value is too short to be
   * auto-redacted (see L1 below). Optional so existing call sites / tests
   * that don't pass one degrade silently.
   */
  logger?: Logger;
  /** Write side effects (rotation record, grant cleanup). Optional in tests. */
  getLifecycle?: () => SecretWriteLifecycle | undefined;
}): SecretAdminService {
  return {
    async list() {
      const backend = await getActiveBackend();
      const all = await listAllSecretMetadata({ backend });
      // Hide platform-internal secrets (registry token, connection creds)
      // from the user-facing list — they aren't user-managed named secrets.
      return all.filter((m) => !isInternalSecretName(m.name));
    },

    async setSecret({ name, value, description, createdBy }) {
      const backend = await getActiveBackend();
      if (!backend.capabilities.write || !backend.set) {
        throw new Error(
          `Backend "${backend.id}" is read-only; manage secrets in the external store.`,
        );
      }
      // Values below MIN_MASKABLE_LENGTH can't be auto-redacted by the
      // by-value masker (they'd over-mask coincidental substrings of normal
      // output). Don't silently change the threshold — warn so the operator
      // knows this secret won't be scrubbed from run logs / errors if it
      // ever surfaces. (Length only; never echo the value.)
      if (value.length < MIN_MASKABLE_LENGTH) {
        logger?.warn(
          `Secret "${name}" is ${value.length} character(s) long; values shorter than ${MIN_MASKABLE_LENGTH} cannot be auto-redacted from logs or error output. Consider a longer value.`,
        );
      }
      const created = (await backend.get({ name })) === undefined;
      await backend.set({ name, value, description, createdBy });
      const change: SecretChangeKind = created ? "created" : "rotated";
      // The value lives in the (possibly external) backend and cannot join a
      // database transaction. The DB-side record (rotation stamp) and the
      // outbox event share one transaction.
      const lifecycle = getLifecycle?.();
      await (lifecycle
        ? lifecycle.transaction(async (tx) => {
            await lifecycle.afterSet({ name, created, tx });
            await recordLifecycle({ name, change, tx });
          })
        : recordLifecycle({ name, change }));
      await onChanged({ name, change });
      return { created };
    },

    async deleteSecret({ name }) {
      const backend = await getActiveBackend();
      if (!backend.capabilities.write || !backend.delete) {
        throw new Error(
          `Backend "${backend.id}" is read-only; manage secrets in the external store.`,
        );
      }
      await backend.delete({ name });
      const lifecycle = getLifecycle?.();
      await (lifecycle
        ? lifecycle.transaction(async (tx) => {
            await lifecycle.afterDelete({ name, tx });
            await recordLifecycle({ name, change: "deleted", tx });
          })
        : recordLifecycle({ name, change: "deleted" }));
      await lifecycle?.afterDeleteCommitted({ name });
      await onChanged({ name, change: "deleted" });
    },
  };
}
