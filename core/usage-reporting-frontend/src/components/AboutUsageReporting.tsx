import React from "react";
import { Link } from "react-router";
import { BarChart3 } from "lucide-react";
import { SettingsSection, standaloneLinkClass } from "@checkstack/ui";
import { resolveRoute } from "@checkstack/common";
import { accessApiRef, useApi } from "@checkstack/frontend-api";
import {
  usageReportingAccess,
  usageReportingRoutes,
  type UsageReportingLevel,
} from "@checkstack/usage-reporting-common";
import { useUsageReportingStatus } from "../hooks";
import { describeLevel } from "../logic/status-text";

/**
 * The About page line: "Usage reports: Off | Basic | Usage | Errors". It is
 * a link to the settings page for those who hold the manage rule; other
 * signed-in users see the plain status. Signed-out visitors see
 * nothing (the status needs a session).
 */
export function AboutUsageReporting(): React.ReactElement | null {
  const { data: status } = useUsageReportingStatus();
  const accessApi = useApi(accessApiRef);
  const { allowed: canOpenSettings } = accessApi.useAccess(
    usageReportingAccess.settings,
  );
  if (status === undefined) return null;
  const level: UsageReportingLevel = status.level;

  return (
    <SettingsSection id="usage-reports">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <BarChart3
          className="h-4 w-4 text-muted-foreground"
          aria-hidden="true"
        />
        <span className="text-foreground">
          Usage reports:{" "}
          <strong>{describeLevel({ level })}</strong>
          {status.source === "environment" && (
            <span className="text-muted-foreground"> (set by your server administrator)</span>
          )}
        </span>
        {canOpenSettings && (
          <Link
            to={resolveRoute(usageReportingRoutes.routes.settings)}
            className={standaloneLinkClass}
          >
            Review in settings
          </Link>
        )}
      </div>
    </SettingsSection>
  );
}
