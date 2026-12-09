import { implement, ORPCError } from "@orpc/server";
import {
  autoAuthMiddleware,
  correlationMiddleware,
  type Logger,
  type RpcContext,
} from "@checkstack/backend-api";
import {
  computeSecretRotation,
  countSecretReferences,
  pluginMetadata,
  secretsAccess,
  secretsContract,
  type BackendConfigDto,
  type SecretListItem,
  type SecretMetadata,
  type SecretUsage,
  type SetBackendConfigInput,
} from "@checkstack/secrets-common";
import {
  extractErrorMessage,
  isRuleGranted,
  qualifyAccessRuleId,
} from "@checkstack/common";
import { createFilterAccessibleIds } from "@checkstack/command-backend";
import type { SecretBackendRegistry } from "./secret-backend-registry";
import {
  createSecretAdminService,
  type SecretWriteLifecycle,
} from "./admin-service";
import { isBackendWritable } from "./secret-backend";
import type { SecretPolicyRecord, SecretPolicyStore } from "./policy-store";
import {
  aggregateSecretUsage,
  type SecretReferenceContributor,
} from "./secret-reference";

const os = implement(secretsContract)
  .$context<RpcContext>()
  .use(correlationMiddleware)
  .use(autoAuthMiddleware);

const QUALIFIED_MANAGE_RULE = qualifyAccessRuleId(
  pluginMetadata,
  secretsAccess.secret.manage,
);

/**
 * PURE: may the caller see the active backend's CONNECTION metadata (Vault
 * address, mounts, role, namespace)? `getBackendConfig` is readable by every
 * `secrets.secret.read` holder (a default rule, for the editor autocomplete),
 * but the connection details are infrastructure reconnaissance only the
 * secrets managers need. Wildcard admins and trusted services see them.
 */
export function canSeeBackendConnectionMeta(
  user: RpcContext["user"],
): boolean {
  if (!user) return false;
  if (user.type === "service") return true;
  const rules = user.accessRules ?? [];
  return isRuleGranted({ granted: rules, rule: QUALIFIED_MANAGE_RULE });
}

/**
 * PURE: merge backend metadata with Checkstack's policy rows into list items.
 * Without a Checkstack rotation record, a WRITABLE backend's `updatedAt` is
 * the last value change (writes only happen through Checkstack); a
 * read-through backend's timestamps are not a rotation signal, so its
 * rotation stays unknown until an operator records one.
 */
export function toSecretListItems({
  metadata,
  policies,
  backendWritable,
  now,
}: {
  metadata: readonly SecretMetadata[];
  policies: readonly SecretPolicyRecord[];
  backendWritable: boolean;
  now: Date;
}): SecretListItem[] {
  const byName = new Map(policies.map((p) => [p.name, p]));
  return metadata.map((m) => {
    const policy = byName.get(m.name);
    const rotateEveryDays = policy?.rotateEveryDays ?? null;
    const rotatedAt =
      policy?.rotatedAt ?? (backendWritable ? m.updatedAt : null);
    const { status, nextRotationAt } = computeSecretRotation({
      rotateEveryDays,
      rotatedAt,
      now,
    });
    return {
      ...m,
      rotateEveryDays,
      rotatedAt,
      rotationStatus: status,
      nextRotationAt,
    };
  });
}

/**
 * PURE: may `name` be deleted given its usage? A secret is in use when it has
 * ANY reference, visible or hidden (hidden references must never read as
 * "unused"), or when a source could not be checked. `force` overrides.
 */
export function decideSecretDeletion({
  usage,
  name,
  force,
}: {
  usage: SecretUsage;
  name: string;
  force: boolean;
}): { allowed: true } | { allowed: false; message: string } {
  if (force) return { allowed: true };
  const total = countSecretReferences({ usage, secretName: name });
  const visible = usage.references.filter((r) => r.secretName === name);
  const hidden = usage.hiddenCounts[name] ?? 0;
  if (total === 0 && usage.inaccessibleSources.length === 0) {
    return { allowed: true };
  }
  const parts: string[] = [];
  if (visible.length > 0) {
    parts.push(
      visible
        .slice(0, 10)
        .map((r) => `${r.kindLabel} "${r.objectName}"`)
        .join(", ") + (visible.length > 10 ? ` and ${visible.length - 10} more` : ""),
    );
  }
  if (hidden > 0) {
    parts.push(`${hidden} item(s) you cannot see`);
  }
  if (usage.inaccessibleSources.length > 0) {
    parts.push(
      `usage could not be checked for: ${usage.inaccessibleSources.join(", ")}`,
    );
  }
  return {
    allowed: false,
    message: `Secret "${name}" is still in use (${parts.join("; ")}). Remove the references first, or delete with force to break them.`,
  };
}

/** A backend write failed (read-only backend, unreachable, ...). */
function writeError(error: unknown): never {
  throw new ORPCError("NOT_IMPLEMENTED", {
    message: extractErrorMessage(error),
  });
}

/** The user id recorded as a secret's creator (services record none). */
function createdByOf(context: RpcContext): string | undefined {
  const actor = context.user;
  return actor && actor.type !== "service" ? actor.id : undefined;
}

export interface SecretsRouterDeps {
  backends: SecretBackendRegistry;
  /** Resolve the currently active backend id. */
  getActiveBackendId: () => Promise<string>;
  /** Persist the active backend id. */
  setActiveBackendId: (id: string) => Promise<void>;
  /** Notify consumers (e.g. gitops) that a secret changed. */
  emitChanged: (input: {
    name: string;
    change: "created" | "rotated" | "deleted";
  }) => Promise<void>;
  /** Logger for the admin service's short-secret warning. */
  logger?: Logger;
  /** Per-secret policy + rotation record (shared DB). */
  policyStore?: SecretPolicyStore;
  /** Rotation stamp + grant cleanup after every write. */
  lifecycle?: SecretWriteLifecycle;
  /** Contributed reference sources (`secretReferenceExtensionPoint`). */
  listReferenceContributors?: () => readonly SecretReferenceContributor[];
  /** Shared persistence of the last `testBackend` result. */
  lastCheckStore?: {
    load(): Promise<
      | { backend: string; ok: boolean; checkedAt: string; message?: string }
      | undefined
    >;
    save(input: {
      backend: string;
      ok: boolean;
      checkedAt: string;
      message?: string;
    }): Promise<void>;
  };
  now?: () => Date;
}

export function createSecretsRouter({
  backends,
  getActiveBackendId,
  setActiveBackendId,
  emitChanged,
  logger,
  policyStore,
  lifecycle,
  listReferenceContributors = () => [],
  lastCheckStore,
  now = () => new Date(),
}: SecretsRouterDeps) {
  // The router shares the admin service so write semantics + change events
  // stay identical whether a secret is managed via the central UI or via a
  // consumer plugin (e.g. gitops) delegating to secretAdminRef.
  const admin = createSecretAdminService({
    getActiveBackend: async () => backends.get(await getActiveBackendId()),
    onChanged: emitChanged,
    logger,
    getLifecycle: () => lifecycle,
  });

  const activeBackendWritable = async (): Promise<boolean> => {
    const id = await getActiveBackendId();
    return backends.has(id)
      ? isBackendWritable({ backend: backends.get(id) })
      : false;
  };

  const usageFor = async ({
    context,
    secretNames,
  }: {
    context: RpcContext;
    secretNames?: string[];
  }): Promise<SecretUsage> =>
    aggregateSecretUsage({
      contributors: listReferenceContributors(),
      filterReadableIds: createFilterAccessibleIds({
        user: context.user,
        auth: context.auth,
      }),
      secretNames,
      onError: ({ sourceId, message }) =>
        logger?.warn(
          `Secret usage source "${sourceId}" failed: ${message}`,
        ),
    });

  const listSecrets = os.listSecrets.handler(async () => {
    // Metadata only — never values.
    const [metadata, policies, backendWritable] = await Promise.all([
      admin.list(),
      policyStore?.list() ?? Promise.resolve([]),
      activeBackendWritable(),
    ]);
    return toSecretListItems({
      metadata,
      policies,
      backendWritable,
      now: now(),
    });
  });

  const listSecretNames = os.listSecretNames.handler(async () => {
    const metadata = await admin.list();
    return metadata.map((m) => m.name);
  });

  const getSecretUsage = os.getSecretUsage.handler(
    async ({ input, context }) =>
      usageFor({ context, secretNames: input?.secretNames }),
  );

  const createSecret = os.createSecret.handler(async ({ input, context }) => {
    const existing = await admin.list();
    if (existing.some((m) => m.name === input.name)) {
      throw new ORPCError("CONFLICT", {
        message: `A secret named "${input.name}" already exists. Rotate it instead.`,
      });
    }
    try {
      await admin.setSecret({
        name: input.name,
        value: input.value,
        description: input.description,
        createdBy: createdByOf(context),
      });
    } catch (error) {
      writeError(error);
    }
    if (input.rotateEveryDays !== undefined && policyStore) {
      await policyStore.setRotateEveryDays({
        name: input.name,
        rotateEveryDays: input.rotateEveryDays,
      });
    }
    const all = await admin.list();
    const meta = all.find((m) => m.name === input.name);
    return { id: meta?.id ?? input.name, name: input.name };
  });

  const setSecret = os.setSecret.handler(async ({ input, context }) => {
    try {
      await admin.setSecret({
        name: input.name,
        value: input.value,
        description: input.description,
        createdBy: createdByOf(context),
      });
    } catch (error) {
      writeError(error);
    }

    const after = await admin.list();
    const meta = after.find((m) => m.name === input.name);
    return { id: meta?.id ?? input.name, name: input.name };
  });

  const assertExists = async (name: string): Promise<void> => {
    const existing = await admin.list();
    if (!existing.some((m) => m.name === name)) {
      throw new ORPCError("NOT_FOUND", {
        message: `Secret "${name}" does not exist.`,
      });
    }
  };

  const updateSecretPolicy = os.updateSecretPolicy.handler(
    async ({ input }) => {
      await assertExists(input.name);
      if (!policyStore) {
        throw new ORPCError("NOT_IMPLEMENTED", {
          message: "The secret policy store is not initialized.",
        });
      }
      await policyStore.setRotateEveryDays({
        name: input.name,
        rotateEveryDays: input.rotateEveryDays,
      });
      return { success: true };
    },
  );

  const markSecretRotated = os.markSecretRotated.handler(async ({ input }) => {
    await assertExists(input.name);
    if (!policyStore) {
      throw new ORPCError("NOT_IMPLEMENTED", {
        message: "The secret policy store is not initialized.",
      });
    }
    const at = now();
    await policyStore.recordRotation({ name: input.name, at });
    return { rotatedAt: at };
  });

  const deleteSecret = os.deleteSecret.handler(async ({ input, context }) => {
    const usage = await usageFor({ context, secretNames: [input.name] });
    const decision = decideSecretDeletion({
      usage,
      name: input.name,
      force: input.force === true,
    });
    if (!decision.allowed) {
      throw new ORPCError("CONFLICT", { message: decision.message });
    }
    try {
      await admin.deleteSecret({ name: input.name });
    } catch (error) {
      writeError(error);
    }
    return { success: true };
  });

  const getBackendConfig = os.getBackendConfig.handler(async ({ context }) => {
    const activeBackend = await getActiveBackendId();
    // Surface the active backend's connection metadata (never credentials).
    const active = backends.has(activeBackend)
      ? backends.get(activeBackend)
      : undefined;
    const dto: BackendConfigDto = {
      activeBackend,
      availableBackends: backends.ids(),
      // Capability flag the UI uses to hide write controls for read-through
      // backends. False when the active backend is unresolved/read-only.
      writable: active ? isBackendWritable({ backend: active }) : false,
    };
    // Connection metadata is manage-only: read-only callers get the active
    // backend id + capability flags, never the Vault address/mount/role.
    if (active?.getConfigMeta && canSeeBackendConnectionMeta(context.user)) {
      dto.vault = await active.getConfigMeta();
    }
    const lastCheck = await lastCheckStore?.load();
    if (lastCheck && lastCheck.backend === activeBackend) {
      dto.lastCheck = {
        ok: lastCheck.ok,
        checkedAt: new Date(lastCheck.checkedAt),
        message: lastCheck.message,
      };
    }
    return dto;
  });

  const setBackendConfig = os.setBackendConfig.handler(async ({ input }) => {
    // Configure the target backend (e.g. Vault address/auth/credential)
    // BEFORE switching to it, so we never activate an unconfigured backend.
    if (input.vault) {
      const target = backends.has(input.activeBackend)
        ? backends.get(input.activeBackend)
        : undefined;
      if (!target?.configure) {
        throw new ORPCError("BAD_REQUEST", {
          message: `Backend "${input.activeBackend}" is not configurable.`,
        });
      }
      const vault: NonNullable<SetBackendConfigInput["vault"]> = input.vault;
      await target.configure(vault);
    }
    if (!backends.has(input.activeBackend)) {
      throw new ORPCError("BAD_REQUEST", {
        message: `Backend "${input.activeBackend}" is not registered.`,
      });
    }
    await setActiveBackendId(input.activeBackend);
    return { success: true };
  });

  const testBackend = os.testBackend.handler(async ({ input }) => {
    const id = input.backend ?? (await getActiveBackendId());
    let result: { ok: boolean; message: string };
    if (backends.has(id)) {
      const backend = backends.get(id);
      if (backend.test) {
        try {
          result = await backend.test();
        } catch (error) {
          result = { ok: false, message: extractErrorMessage(error) };
        }
      } else {
        // A backend with no external connectivity (e.g. local) is always ok.
        result = { ok: true, message: `Backend "${id}" requires no connectivity.` };
      }
    } else {
      return { ok: false, message: `Backend "${id}" is not registered.` };
    }
    try {
      await lastCheckStore?.save({
        backend: id,
        ok: result.ok,
        checkedAt: now().toISOString(),
        message: result.message,
      });
    } catch (error) {
      logger?.warn(
        `Could not record the secrets backend check: ${extractErrorMessage(error)}`,
      );
    }
    return result;
  });

  return os.router({
    listSecrets,
    listSecretNames,
    getSecretUsage,
    createSecret,
    setSecret,
    updateSecretPolicy,
    markSecretRotated,
    deleteSecret,
    getBackendConfig,
    setBackendConfig,
    testBackend,
  });
}
