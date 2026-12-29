import { implement } from "@orpc/server";
import type { AnyContractProcedure } from "@orpc/contract";
import type { z } from "zod";
import type { SettingsDefinition } from "@checkstack/common";
import { schemaHasSecret } from "@checkstack/common/host";
import { storedSecretFieldsOf } from "./config-secrets";
import type { SettingsService } from "./config-service";
import type { AuthUser } from "./types";
import {
  autoAuthMiddleware,
  correlationMiddleware,
  type RpcContext,
} from "./rpc";

/** What `env.registerSettings` takes besides the definition. */
export interface RegisterSettingsOptions<T extends z.ZodObject> {
  /**
   * Runs after a change was saved through the settings page / API, on the pod
   * that served the request, with the full new value (secrets decrypted; it
   * is server-side only). Use it to apply the setting (restart a timer,
   * refresh a cache). The platform also emits the `core.config.updated` hook
   * (redacted) so other pods can react.
   */
  onChange?: (args: { value: z.infer<T> }) => void | Promise<void>;
  /**
   * Runs BEFORE an update is stored, with the incoming patch, the stored value
   * (secrets decrypted; server-side only) and the caller. Throw (an
   * `ORPCError`) to refuse the write. Use it for authorization or validation
   * that the schema cannot express: for example checking that a caller may
   * reference the secrets a patch names.
   */
  beforeChange?: (args: {
    patch: Partial<z.infer<T>>;
    previous: z.infer<T>;
    user: AuthUser | undefined;
    /** The request context (for read scopes: `resolveCallerReadScope`). */
    context: RpcContext;
  }) => void | Promise<void>;
}

/**
 * The handlers behind the get / update procedures `defineSettings` emitted:
 * reads are redacted, an update validates the whole value, stores it and fires
 * `onChange`. Returns an oRPC router fragment keyed by procedure name (empty
 * for an internal store). The host merges it into the plugin's router.
 */
export function createSettingsRouter<
  T extends z.ZodObject,
  TGet extends string,
  TUpdate extends string,
>({
  definition,
  getSettings,
  onChange,
  beforeChange,
  afterChange,
}: {
  definition: SettingsDefinition<T, TGet, TUpdate>;
  getSettings: () => Promise<SettingsService>;
  onChange?: RegisterSettingsOptions<T>["onChange"];
  beforeChange?: RegisterSettingsOptions<T>["beforeChange"];
  /** Platform-side follow-up (the change hook), given the REDACTED value. */
  afterChange?: (args: { redacted: Partial<z.infer<T>> }) => Promise<void>;
}): Record<string, unknown> {
  const { names } = definition;
  if (!names) return {};
  const procedures = definition.procedures as unknown as Record<
    string,
    AnyContractProcedure
  >;
  const os = implement({
    [names.get]: procedures[names.get],
    [names.update]: procedures[names.update],
  } as Record<string, AnyContractProcedure>)
    .$context<RpcContext>()
    .use(correlationMiddleware)
    .use(autoAuthMiddleware) as unknown as Record<
    string,
    {
      handler: (
        fn: (args: { input: unknown; context: RpcContext }) => Promise<unknown>,
      ) => unknown;
    }
  >;

  const redact = (settings: SettingsService) => settings.getRedacted(definition);
  /** The redacted value plus which secrets are stored (see `SettingsReadOf`). */
  const read = async (settings: SettingsService) => {
    const redacted = await redact(settings);
    if (!schemaHasSecret(definition.schema)) return redacted;
    return {
      ...redacted,
      storedSecretFields: storedSecretFieldsOf({
        schema: definition.schema,
        data: await settings.find(definition),
      }),
    };
  };

  return {
    [names.get]: os[names.get].handler(async () => {
      return read(await getSettings());
    }),
    [names.update]: os[names.update].handler(async ({ input, context }) => {
      const settings = await getSettings();
      const patch = input as Partial<z.infer<T>>;
      if (beforeChange) {
        await beforeChange({
          patch,
          previous: await settings.get(definition),
          user: context.user,
          context,
        });
      }
      const value = await settings.update({ def: definition, patch });
      await onChange?.({ value });
      await afterChange?.({ redacted: await redact(settings) });
      return read(settings);
    }),
  };
}
