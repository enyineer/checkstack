import React, { useCallback, useMemo, useState } from "react";
import type { StatusKind } from "@checkstack/common";
import { AppStatusSlot, ExtensionSlot } from "@checkstack/frontend-api";
import { useDocumentStatusIcon } from "@checkstack/ui";
import { faviconStatus, faviconTitlePrefix } from "./worst-status-favicon.logic";

/**
 * Live favicon: mounts the headless {@link AppStatusSlot} once, collects each
 * source's worst-status report and swaps the tab icon (and title prefix) to
 * the worst of them. The shell never knows WHICH plugins report; domain
 * plugins fill the slot. Mounted once in the app shell layout.
 */
export function WorstStatusFavicon(): React.ReactElement {
  const [reports, setReports] = useState<Record<string, StatusKind | undefined>>(
    {},
  );

  const reportStatus = useCallback(
    (sourceId: string, status?: StatusKind) => {
      setReports((prev) =>
        prev[sourceId] === status ? prev : { ...prev, [sourceId]: status },
      );
    },
    [],
  );

  const status = useMemo(
    () => faviconStatus({ reports: Object.values(reports) }),
    [reports],
  );
  useDocumentStatusIcon({
    status,
    titlePrefix: faviconTitlePrefix({ status }),
  });

  const context = useMemo(() => ({ reportStatus }), [reportStatus]);
  return <ExtensionSlot slot={AppStatusSlot} context={context} />;
}
