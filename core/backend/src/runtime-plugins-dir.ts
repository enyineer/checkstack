import path from "node:path";

/**
 * Where runtime-installed plugins are unpacked: `CHECKSTACK_RUNTIME_PLUGINS_DIR`
 * when set, else `runtime_plugins/` under the working directory. The folder is
 * a cache; the backend rebuilds it from `plugin_artifacts` on boot.
 */
export function resolveRuntimePluginsDir({
  env,
  cwd,
}: {
  env: Record<string, string | undefined>;
  cwd: string;
}): string {
  const configured = env.CHECKSTACK_RUNTIME_PLUGINS_DIR?.trim();
  return path.resolve(cwd, configured || "runtime_plugins");
}
