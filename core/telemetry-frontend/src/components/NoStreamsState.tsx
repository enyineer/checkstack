import { Link } from "react-router";
import { accessApiRef, useApi } from "@checkstack/frontend-api";
import { resolveRoute } from "@checkstack/common";
import { Button, EmptyState } from "@checkstack/ui";
import { Radio } from "lucide-react";
import { TelemetryApi, telemetryRoutes } from "@checkstack/telemetry-common";

/**
 * The one empty state of a Signals explorer tab when the covered scope has no
 * stream at all. Telling the user to widen the time range or loosen a filter
 * would be wrong: nothing has ever been connected. "Add source" shows only to
 * a caller the contract lets create one.
 */
export function NoStreamsState({
  kind,
}: {
  kind: "log" | "metric" | "trace";
}) {
  const accessApi = useApi(accessApiRef);
  const { allowed: canCreate } = accessApi.useProcedureAccess(
    TelemetryApi.contract.createSource,
  );
  return (
    <EmptyState
      icon={<Radio className="h-8 w-8" />}
      title={`No ${kind} streams yet`}
      description="Signals show the logs, metrics and traces sent to Checkstack. Connect a source to start."
      actions={
        canCreate ? (
          <Button asChild>
            <Link to={resolveRoute(telemetryRoutes.routes.sourceCreate)}>
              Add source
            </Link>
          </Button>
        ) : undefined
      }
    />
  );
}
