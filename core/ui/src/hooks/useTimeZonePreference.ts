import { useSyncExternalStore } from "react";
import {
  getTimeZonePreference,
  subscribeTimeZonePreference,
  type TimeZonePreference,
} from "../formatting/time-zone";

/**
 * The user's display time zone preference (`local`, `utc` or an IANA zone),
 * re-rendering the component when it changes. Charts use it so their memoized
 * axes are recomputed; the pure formatters read the same store.
 */
export function useTimeZonePreference(): TimeZonePreference {
  return useSyncExternalStore(
    subscribeTimeZonePreference,
    getTimeZonePreference,
    getTimeZonePreference,
  );
}
