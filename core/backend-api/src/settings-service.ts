import type { z } from "zod";
import {
  mergePartialUpdate,
  type SettingsStoreDefinition,
} from "@checkstack/common";
import type { ConfigService, SettingsService } from "./config-service";

/**
 * `coreServices.settings`: typed reads and writes of a plugin's
 * `defineSettings` definitions, over the plugin's {@link ConfigService}.
 *
 * - A row that was never saved reads as the definition's `default`.
 * - A stored row older than the definition's `version` is migrated on read
 *   (and re-saved), exactly like any other stored config.
 * - `update` changes only the fields the patch names, nested ones too.
 * - A write validates the WHOLE value (bounds included) before storing, and a
 *   blank or absent secret keeps the stored one.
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

  const set = async <T extends z.ZodObject>({
    def,
    value,
  }: {
    def: SettingsStoreDefinition<T>;
    value: z.infer<T>;
  }): Promise<void> => {
    const validated = def.config.validate(value);
    await config.set({ id: def.id, config: def.config, data: validated });
  };

  return {
    get,
    set,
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
      const next = mergePartialUpdate({
        schema: def.schema,
        current,
        update: patch,
      });
      await set({ def, value: next });
      return next;
    },
    async reset(def) {
      await config.delete({ id: def.id });
    },
  };
}
