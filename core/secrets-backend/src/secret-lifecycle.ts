import {
  emitResourceLifecycle,
  type EmitHookFn,
  type OutboxExecutor,
} from "@checkstack/backend-api";
import {
  secretsChangedHook,
  secretsResourceTypes,
  type SecretChangeKind,
} from "@checkstack/secrets-common";

/**
 * Announce a committed secret write on the domain hook
 * (`secrets.secret.changed`). Not an outbox hook, so it is emitted AFTER the
 * write transaction committed (see {@link emitSecretLifecycle} for the
 * transactional half).
 */
export async function emitSecretChanged({
  emitHook,
  name,
  change,
}: {
  emitHook: EmitHookFn;
  name: string;
  change: SecretChangeKind;
}): Promise<void> {
  await emitHook({ hook: secretsChangedHook, payload: { name, change } });
}

/**
 * Record the generic `core.resource.*` lifecycle event of a secret write
 * THROUGH `tx`, the transaction that wrote the secret's policy/rotation row,
 * so the event commits or rolls back with it. A secret's resource id is its
 * NAME (team grants are keyed on it); a value never travels on the hook. A
 * rotation is an `updated` whose changed field is `value`.
 *
 * Every secret write funnels through the admin service, which calls this, so
 * the central UI, the agent and the GitOps proxy cannot drift.
 */
export async function emitSecretLifecycle({
  emitHook,
  name,
  change,
  tx,
}: {
  emitHook: EmitHookFn;
  name: string;
  change: SecretChangeKind;
  tx?: OutboxExecutor;
}): Promise<void> {
  switch (change) {
    case "created": {
      await emitResourceLifecycle({
        emitHook,
        event: "created",
        resourceType: secretsResourceTypes.secret,
        ids: [name],
        tx,
      });
      break;
    }
    case "rotated": {
      await emitResourceLifecycle({
        emitHook,
        event: "updated",
        resourceType: secretsResourceTypes.secret,
        ids: [name],
        changedFields: ["value"],
        tx,
      });
      break;
    }
    case "deleted": {
      await emitResourceLifecycle({
        emitHook,
        event: "deleted",
        resourceType: secretsResourceTypes.secret,
        ids: [name],
        tx,
      });
      break;
    }
  }
}

/** A policy or rotation-record change on an existing secret: an `updated`. */
export async function emitSecretPolicyUpdated({
  emitHook,
  name,
  changedFields,
  tx,
}: {
  emitHook: EmitHookFn;
  name: string;
  changedFields: readonly string[];
  tx?: OutboxExecutor;
}): Promise<void> {
  await emitResourceLifecycle({
    emitHook,
    event: "updated",
    resourceType: secretsResourceTypes.secret,
    ids: [name],
    changedFields,
    tx,
  });
}
