import React from "react";
import { accessApiRef, useApi } from "@checkstack/frontend-api";
import { cacheAccess } from "@checkstack/cache-common";
import { CacheConfigTab } from "./CacheConfigTab";
import { CacheRuntimePanel } from "./CacheRuntimePanel";

/**
 * Settings > Queue and cache > Cache (contributed to the queue plugin's
 * page): live cache stats, then the provider configuration.
 */
export function CacheSettingsSection(): React.ReactElement {
  const accessApi = useApi(accessApiRef);
  const canUpdate = accessApi.useAccess(cacheAccess.settings.manage).allowed;
  return (
    <div id="section-cache" className="space-y-6">
      <CacheRuntimePanel />
      <CacheConfigTab canUpdate={canUpdate} />
    </div>
  );
}
