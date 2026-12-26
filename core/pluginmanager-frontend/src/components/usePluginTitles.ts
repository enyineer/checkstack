import { useMemo } from "react";
import { readyData, usePluginClient } from "@checkstack/frontend-api";
import {
  PluginManagerApi,
  pluginIdFromPackageName,
  type InstalledPlugin,
} from "@checkstack/pluginmanager-common";

/** The names the loaded plugins declare, by plugin id. Empty until they are known. */
export function usePluginTitles({
  plugins,
}: {
  plugins: readonly InstalledPlugin[] | undefined;
}): Readonly<Record<string, string>> {
  const client = usePluginClient(PluginManagerApi);
  const pluginIds = useMemo(
    () => [
      ...new Set(
        (plugins ?? []).flatMap(({ name, metadata }) => [
          pluginIdFromPackageName({ name }),
          ...(metadata?.checkstack?.pluginId ? [metadata.checkstack.pluginId] : []),
        ]),
      ),
    ],
    [plugins],
  );
  // false-all-clear-safe: titles only decorate names; without them a plugin is named after its id.
  const read = client.getPluginTitles.useGatedQuery(
    { pluginIds },
    { enabled: pluginIds.length > 0 },
  );
  const titles = readyData(read)?.titles;
  return useMemo(() => titles ?? {}, [titles]);
}
