import React from "react";
import { AlertTriangle } from "lucide-react";
import { usePluginClient } from "@checkstack/frontend-api";
import { DashboardsApi } from "@checkstack/dashboards-common";
import {
  Alert,
  AlertContent,
  AlertDescription,
  AlertIcon,
  AlertTitle,
  Button,
} from "@checkstack/ui";

/**
 * Shown while a dashboard is (about to be) published as `public`: panels are
 * queried as the visitor, so a data source the Anonymous role may not use
 * shows no access to visitors. Names each missing capability (and says when
 * it cannot be granted to guests at all). Renders nothing while loading, when
 * the check is not available to the caller, or when there is nothing to warn
 * about. A FAILED check says so (it never reads as "nothing to warn about").
 */
export const PublicAccessWarning: React.FC<{
  visibility: string;
  dataSourceIds: string[];
}> = ({ visibility, dataSourceIds }) => {
  const client = usePluginClient(DashboardsApi);
  const read = client.getPublicAccessGaps.useGatedQuery(
    { dataSourceIds },
    { enabled: visibility === "public" },
  );
  if (visibility !== "public") return null;
  if (read.state === "error") {
    return (
      <Alert tone="warning">
        <AlertIcon>
          <AlertTriangle className="size-4" />
        </AlertIcon>
        <AlertContent>
          <AlertTitle>Could not check what visitors can see</AlertTitle>
          <AlertDescription>
            Some panels may be empty for visitors who are not signed in.{" "}
            <Button
              variant="link"
              size="sm"
              className="h-auto p-0"
              onClick={() => void read.refetch()}
            >
              Check again
            </Button>
          </AlertDescription>
        </AlertContent>
      </Alert>
    );
  }
  if (read.state !== "ready" || read.data.gaps.length === 0) return null;
  const data = read.data;
  return (
    <Alert tone="warning">
      <AlertIcon>
        <AlertTriangle className="size-4" />
      </AlertIcon>
      <AlertContent>
        <AlertTitle>Visitors who are not signed in will not see everything</AlertTitle>
        <AlertDescription>
          <ul className="mt-1 list-disc space-y-1 pl-4">
            {data.gaps.map((gap) => (
              <li key={gap.source}>
                <span className="font-medium">{gap.label}</span>: visitors need{" "}
                {gap.missing
                  .map((m) =>
                    m.publicSafe
                      ? m.title
                      : `${m.title} (cannot be given to visitors who are not signed in)`,
                  )
                  .join(", ")}
                .
              </li>
            ))}
          </ul>
        </AlertDescription>
      </AlertContent>
    </Alert>
  );
};
