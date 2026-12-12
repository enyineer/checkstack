import React from "react";
import { useTimeZonePreference } from "../hooks/useTimeZonePreference";

/**
 * Remounts its subtree when the display time zone changes, so every timestamp
 * formatted during render (the shared formatters are plain functions, not
 * subscribers) shows the new zone immediately. Changing the zone is rare and
 * happens on the Appearance page, so the remount is cheap.
 */
export const TimeZoneBoundary: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const preference = useTimeZonePreference();
  return <React.Fragment key={preference}>{children}</React.Fragment>;
};
