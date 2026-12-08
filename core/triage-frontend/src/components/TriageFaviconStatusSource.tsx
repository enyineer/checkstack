import React, { useEffect } from "react";
import type { AppStatusSlot, SlotContext } from "@checkstack/frontend-api";
import { useIssueCount } from "../hooks/useIssueCount";

/** Source id this filler reports under. */
export const TRIAGE_FAVICON_SOURCE_ID = "triage";

/**
 * Headless {@link AppStatusSlot} filler: reports the worst status of the
 * systems on the user's Home (their chosen scope, snoozed systems excluded),
 * so the tab icon matches what Home shows. One cross-domain read
 * (`triage.getIssueCount`, shared with the sidebar badge) replaces the
 * health-only source that used to load every system and its health.
 */
export const TriageFaviconStatusSource: React.FC<
  SlotContext<typeof AppStatusSlot>
> = ({ reportStatus }) => {
  const { data } = useIssueCount();
  const status = data ? (data.worstStatus ?? undefined) : undefined;

  useEffect(() => {
    reportStatus(TRIAGE_FAVICON_SOURCE_ID, status);
  }, [reportStatus, status]);

  useEffect(
    () => () => reportStatus(TRIAGE_FAVICON_SOURCE_ID),
    [reportStatus],
  );

  return null;
};
