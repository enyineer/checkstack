import type { z } from "zod";
import {
  mergePartialUpdate,
  type SettingsStoreDefinition,
} from "@checkstack/common";
import { mergeConfigSecrets } from "./config-secrets";
import type { ConfigService, SettingsService } from "./config-service";

/**
 * `coreServices.settings`: typed reads and writes of a plugin's
 * `defineSettings` definitions, over the plugin's {@link ConfigService}.
 *
 * - A row that was never saved reads as the definition's `default`.
 * - A stored row older than the definition's `version` is migrated on read
 *   (and re-saved), exactly like any other stored config.
 * - `update` changes only the fields the patch names, nested ones too.
 * - A write keeps the stored value of a blank or absent secret, then validates
 *   the WHOLE value (bounds included) before storing.
 */
export function createSettingsService({
  config,
}: {
  config: ConfigService;
}): SettingsService {
  const get = async <T extends z.ZodObject>(
    def: SettingsStoreDefinition<T>,
  ): Promise<z.infer<T>> => {
    const stored = await config.get({ id: def.id, config: def.config });
    if (stored === undefined) return def.default;
    // Fields a row lacks (added since it was saved) fall back to the default.
    return { ...def.default, ...stored } as z.infer<T>;
  };

  const save = async <T extends z.ZodObject>({
    def,
    value,
  }: {
    def: SettingsStoreDefinition<T>;
    value: z.infer<T>;
  }): Promise<z.infer<T>> => {
    // Complete the value BEFORE validating it: a kept secret arrives blank, and
    // a required one would be refused. A row that cannot be read is no reason to
    // refuse the save that repairs it; `config.set` keeps its raw secrets.
    let stored: Record<string, unknown> | undefined;
    try {
      stored = await config.get({ id: def.id, config: def.config });
    } catch {
      stored = undefined;
    }
    const complete = mergeConfigSecrets({
      schema: def.schema,
      incoming: value,
      stored,
    });
    const validated = def.config.validate(complete);
    await config.set({
      id: def.id,
      config: def.config,
      data: validated,
      complete: stored !== undefined,
    });
    return validated;
  };

  return {
    get,
    async set(args) {
      await save(args);
    },
    find: (def) => config.get({ id: def.id, config: def.config }),
    findRedacted: (def) =>
      config.getRedacted({ id: def.id, config: def.config }),
    async getRedacted(def) {
      const stored = await config.getRedacted({
        id: def.id,
        config: def.config,
      });
      if (stored === undefined) {
        // The default never carries a stored secret, but strip any declared one.
        const parsed = def.redactedSchema.safeParse(def.default);
        return parsed.success ? parsed.data : {};
      }
      return stored;
    },
    async update({ def, patch }) {
      const current = await get(def);
      return save({
        def,
        value: mergePartialUpdate({
          schema: def.schema,
          current,
          update: patch,
        }),
      });
    },
    async reset(def) {
      await config.delete({ id: def.id });
    },
  };
}
