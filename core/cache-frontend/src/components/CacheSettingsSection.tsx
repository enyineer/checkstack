import React from "react";
import {
  accessApiRef,
  readyData,
  useApi,
  usePluginClient,
} from "@checkstack/frontend-api";
import { CacheApi, cacheAccess } from "@checkstack/cache-common";
import { registryEntryName } from "@checkstack/common";
import { CacheAdvancedCard } from "./CacheAdvancedCard";
import { CacheConfigTab } from "./CacheConfigTab";
import { CacheStatusCard } from "./CacheStatusCard";
import { MISSING_CACHE, cacheNotice } from "./cacheWording.logic";

const REFRESH_INTERVAL_MS = 5000;

/**
 * Settings > Queue and cache > Cache (contributed to the queue plugin's page):
 * how the cache is doing, its settings, and the details under "Advanced".
 */
export function CacheSettingsSection(): React.ReactElement {
  const accessApi = useApi(accessApiRef);
  const canUpdate = accessApi.useAccess(cacheAccess.settings.manage).allowed;
  const client = usePluginClient(CacheApi);
  const statsRead = client.getRuntimeStats.useGatedQuery(undefined, {
    refetchInterval: REFRESH_INTERVAL_MS,
  });
  const stats = readyData(statsRead);
  const plugins = readyData(client.getPlugins.useGatedQuery());
  // `gcTime: 0` like the form below, which seeds from the same query once.
  const configuration = readyData(
    client.getConfiguration.useGatedQuery(undefined, { gcTime: 0 }),
  );
  const activeId = stats?.pluginId ?? configuration?.pluginId;
  return (
    <div id="section-cache" className="space-y-6">
      <CacheStatusCard
        backendName={
          activeId === undefined || plugins === undefined
            ? undefined
            : registryEntryName({ id: activeId, entries: plugins, missing: MISSING_CACHE })
        }
        stats={stats}
        notice={cacheNotice({
          capabilities: plugins?.find((plugin) => plugin.id === activeId)?.capabilities,
          unavailableReason:
            configuration?.status === "unavailable"
              ? (configuration.unavailableReason ?? "The plugin is not installed.")
              : undefined,
        })}
        error={statsRead.state === "error" ? statsRead.error : undefined}
        onRetry={() => void statsRead.refetch()}
      />
      <CacheConfigTab canUpdate={canUpdate} />
      <CacheAdvancedCard />
    </div>
  );
}
