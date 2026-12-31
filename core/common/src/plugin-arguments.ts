import { pluginError } from "./plugin-errors";
import type { PluginMetadata } from "./plugin-metadata";

const missing = ({ what, name, pass }: { what: string; name: string; pass: string }) =>
  pluginError({
    code: "CSP317",
    message:
      `${what}: the argument \`${name}\` is missing. ` +
      `${what} takes one object with named arguments: ${what}({ ${pass}, ... }).`,
  });

/**
 * The plugin id behind the `plugin: pluginMetadata` argument that every
 * `define*` / `create*` helper takes. Throws a coded error that names the helper
 * and the argument when the metadata, or one of `args`, is missing.
 *
 * TypeScript catches this in a typed plugin. A plugin built against another
 * version, or written in plain JavaScript, reaches the helpers unchecked, and
 * "undefined is not an object" names neither the helper nor the argument.
 */
export function declaringPluginId({
  plugin,
  what,
  argument = "plugin",
  args = {},
}: {
  plugin: Pick<PluginMetadata, "pluginId"> | undefined;
  /** The helper, for the message: `defineHook`, `createRoutes`. */
  what: string;
  /** The argument's name, where a helper does not call it `plugin`. */
  argument?: "plugin" | "pluginMetadata";
  /** The other arguments the helper cannot do without, by name. */
  args?: Record<string, unknown>;
}): string {
  if (typeof plugin?.pluginId !== "string") {
    throw missing({
      what,
      name: argument,
      pass: argument === "plugin" ? "plugin: pluginMetadata" : argument,
    });
  }
  const absent = Object.keys(args).find((name) => args[name] === undefined);
  if (absent !== undefined) throw missing({ what, name: absent, pass: `${absent}: ...` });
  return plugin.pluginId;
}
