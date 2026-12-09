import React from "react";
import { AlertTriangle } from "lucide-react";
import { usePluginClient } from "@checkstack/frontend-api";
import { DashboardsApi } from "@checkstack/dashboards-common";
import { Alert, AlertContent, AlertDescription, AlertIcon, AlertTitle } from "@checkstack/ui";

/**
 * Shown while a dashboard is (about to be) published as `public`: panels are
 * queried as the visitor, so a data source the Anonymous role may not use
 * shows an empty panel to guests. Names each missing capability (and says when
 * it cannot be granted to guests at all). Renders nothing while loading, when
 * the check is not available to the caller, or when there is nothing to warn
 * about.
 */
export const PublicAccessWarning: React.FC<{
  visibility: string;
  dataSourceIds: string[];
}> = ({ visibility, dataSourceIds }) => {
  const client = usePluginClient(DashboardsApi);
  const { data } = client.getPublicAccessGaps.useQuery(
    { dataSourceIds },
    { enabled: visibility === "public" },
  );
  if (visibility !== "public" || !data || data.gaps.length === 0) return null;
  return (
    <Alert variant="warning">
      <AlertIcon>
        <AlertTriangle className="size-4" />
      </AlertIcon>
      <AlertContent>
        <AlertTitle>Some of this dashboard will be empty for guests</AlertTitle>
        <AlertDescription>
          <ul className="mt-1 list-disc space-y-1 pl-4">
            {data.gaps.map((gap) => (
              <li key={gap.source}>
                <span className="font-medium">{gap.label}</span> needs{" "}
                {gap.missing
                  .map((m) =>
                    m.publicSafe
                      ? m.title
                      : `${m.title} (cannot be granted to guests)`,
                  )
                  .join(", ")}{" "}
                on the Anonymous role.
              </li>
            ))}
          </ul>
        </AlertDescription>
      </AlertContent>
    </Alert>
  );
};
