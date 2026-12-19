import { useEffect, useState } from "react";
import { readyData, usePluginClient } from "@checkstack/frontend-api";
import type { ScheduleProviderInfo } from "@checkstack/oncall-common";
import { OncallApi } from "./api";

/** The current time, refreshed every `everyMs` (countdowns). */
export function useNow({ everyMs = 15_000 }: { everyMs?: number } = {}): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), everyMs);
    return () => clearInterval(id);
  }, [everyMs]);
  return now;
}

/**
 * The installed schedule providers (label, kind and declared capabilities come
 * from the provider itself). Empty while loading or when the read failed; the
 * callers fall back to a label derived from the id.
 */
export function useScheduleProviders(): ScheduleProviderInfo[] {
  const client = usePluginClient(OncallApi);
  return readyData(client.listScheduleProviders.useGatedQuery({})) ?? [];
}
