import { implement, ORPCError } from "@orpc/server";
import {
  autoAuthMiddleware,
  correlationMiddleware,
  type Logger,
  type RpcContext,
} from "@checkstack/backend-api";
import {
  pluginMetadata,
  secretsAccess,
  secretsContract,
  type BackendConfigDto,
  type SetBackendConfigInput,
} from "@checkstack/secrets-common";
import { extractErrorMessage, qualifyAccessRuleId } from "@checkstack/common";
import type { SecretBackendRegistry } from "./secret-backend-registry";
import { createSecretAdminService } from "./admin-service";
import { isBackendWritable } from "./secret-backend";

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
  return rules.includes("*") || rules.includes(QUALIFIED_MANAGE_RULE);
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
}

export function createSecretsRouter({
  backends,
  getActiveBackendId,
  setActiveBackendId,
  emitChanged,
  logger,
}: SecretsRouterDeps) {
  // The router shares the admin service so write semantics + change events
  // stay identical whether a secret is managed via the central UI or via a
  // consumer plugin (e.g. gitops) delegating to secretAdminRef.
  const admin = createSecretAdminService({
    getActiveBackend: async () => backends.get(await getActiveBackendId()),
    onChanged: emitChanged,
    logger,
  });

  const listSecrets = os.listSecrets.handler(async () => {
    // Metadata only — never values.
    return admin.list();
  });

  const listSecretNames = os.listSecretNames.handler(async () => {
    const metadata = await admin.list();
    return metadata.map((m) => m.name);
  });

  const setSecret = os.setSecret.handler(async ({ input, context }) => {
    const actor = context.user;
    const createdBy =
      actor && actor.type !== "service" ? actor.id : undefined;

    try {
      await admin.setSecret({
        name: input.name,
        value: input.value,
        description: input.description,
        createdBy,
      });
    } catch (error) {
      throw new ORPCError("NOT_IMPLEMENTED", {
        message: extractErrorMessage(error),
      });
    }

    const after = await admin.list();
    const meta = after.find((m) => m.name === input.name);
    return { id: meta?.id ?? input.name, name: input.name };
  });

  const deleteSecret = os.deleteSecret.handler(async ({ input }) => {
    try {
      await admin.deleteSecret({ name: input.name });
    } catch (error) {
      throw new ORPCError("NOT_IMPLEMENTED", {
        message: extractErrorMessage(error),
      });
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
    if (!backends.has(id)) {
      return { ok: false, message: `Backend "${id}" is not registered.` };
    }
    const backend = backends.get(id);
    // A backend with no external connectivity (e.g. local) is always ok.
    if (!backend.test) {
      return { ok: true, message: `Backend "${id}" requires no connectivity.` };
    }
    try {
      return await backend.test();
    } catch (error) {
      return { ok: false, message: extractErrorMessage(error) };
    }
  });

  return os.router({
    listSecrets,
    listSecretNames,
    setSecret,
    deleteSecret,
    getBackendConfig,
    setBackendConfig,
    testBackend,
  });
}
