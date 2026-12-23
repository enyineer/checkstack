import React from "react";
import {
  accessApiRef,
  SettingsContributedSections,
  useApi,
  useSettingsSectionShown,
} from "@checkstack/frontend-api";
import { SettingsPageLayout } from "@checkstack/ui";
import { queueAccess } from "@checkstack/queue-common";
import { QueueConfigTab } from "../components/QueueConfigTab";
import { QueueRuntimePanel } from "../components/QueueRuntimePanel";

/**
 * Settings > Platform > Queue and cache. The Queue section is this plugin's;
 * the Cache section is contributed by the cache plugin and rendered through
 * `SettingsContributedSections`. The shell picks the active section.
 */
export function QueueAndCachePage(): React.ReactElement {
  const accessApi = useApi(accessApiRef);
  const canUpdate = accessApi.useAccess(queueAccess.settings.manage).allowed;
  const showQueue = useSettingsSectionShown("queue");

  return (
    <SettingsPageLayout width="table" title="Queue and cache">
      {showQueue && (
        <div id="section-queue" className="space-y-6">
          <QueueRuntimePanel />
          <QueueConfigTab canUpdate={canUpdate} />
        </div>
      )}
      <SettingsContributedSections pageId="queue-and-cache" />
    </SettingsPageLayout>
  );
}
