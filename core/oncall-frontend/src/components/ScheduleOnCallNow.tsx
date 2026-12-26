import React from "react";
import { readyData, usePluginClient } from "@checkstack/frontend-api";
import {
  QueryErrorState, Skeleton } from "@checkstack/ui";
import { OncallApi } from "../api";
import { chunkContaining, onCallNowText } from "../onCallView.logic";

/** The most schedules one read answers for (the contract's limit). */
const MAX_SCHEDULES_PER_READ = 200;
const REFRESH_MS = 60_000;

/**
 * Who is on call on one schedule right now. Every row asks the same question
 * for its chunk of the whole list, so the rows share one request. An answer
 * that could not be read says so: it is never shown as "nobody".
 */
export const ScheduleOnCallNow: React.FC<{
  scheduleId: string;
  /** Keep it stable between renders (`useMemo`). */
  visibleScheduleIds: readonly string[];
}> = ({ scheduleId, visibleScheduleIds }) => {
  const client = usePluginClient(OncallApi);
  const read = client.whoIsOnCallForSchedules.useGatedQuery(
    {
      scheduleIds: chunkContaining({
        ids: visibleScheduleIds,
        id: scheduleId,
        size: MAX_SCHEDULES_PER_READ,
      }),
    },
    { refetchInterval: REFRESH_MS, keepPrevious: true },
  );
  if (read.state === "denied") return null;
  if (read.state === "error") {
    return (
      <QueryErrorState compact className="text-xs" error={read.error} resource="who is on call" onRetry={() => void read.refetch()} />
    );
  }
  const data = readyData(read);
  if (!data) return <Skeleton className="h-4 w-24" />;
  const { text, tone, detail } = onCallNowText({
    answer: data.schedules[scheduleId],
  });
  return (
    <span
      className={
        tone === "person"
          ? "font-medium"
          : tone === "gap"
            ? "text-warning"
            : "text-muted-foreground"
      }
      title={detail}
    >
      {text}
    </span>
  );
};
