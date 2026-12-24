import React from "react";
import {
  accessApiRef,
  SettingsContributedSections,
  useApi,
  useSettingsSectionShown,
} from "@checkstack/frontend-api";
import { SettingsPageLayout } from "@checkstack/ui";
import { queueAccess } from "@checkstack/queue-common";
import { QueueSection } from "../components/QueueSection";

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
      {showQueue && <QueueSection canUpdate={canUpdate} />}
      <SettingsContributedSections pageId="queue-and-cache" />
    </SettingsPageLayout>
  );
}
