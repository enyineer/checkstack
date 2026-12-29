import React from "react";
import {
  readyData,
  usePluginClient,
  useApi,
  accessApiRef,
  type SlotContext,
} from "@checkstack/frontend-api";
import { SystemTabsSlot, CatalogApi } from "@checkstack/catalog-common";
import { AnomalyApi, type AnomalyDto } from "@checkstack/anomaly-common";
import { HealthCheckApi } from "@checkstack/healthcheck-common";
import { Button, LoadingSkeleton, QueryErrorState } from "@checkstack/ui";
import { Bell, BellOff } from "lucide-react";
import { AnomalyTable } from "./AnomalyTable";
import { mutesOfField } from "./mutedFields.logic";

type Props = SlotContext<typeof SystemTabsSlot>;

/**
 * The Anomalies tab of a system: its confirmed anomalies, then the possible
 * ones, in the table of the Anomalies page. On top of it a person can mute the
 * notifications, for one value or for the whole system.
 */
export const SystemAnomalyWidget: React.FC<Props> = ({ system }) => {
  const anomalyClient = usePluginClient(AnomalyApi);
  const catalogClient = usePluginClient(CatalogApi);
  const healthCheckClient = usePluginClient(HealthCheckApi);
  const accessApi = useApi(accessApiRef);
  // Muting is a preference of the signed-in person (contract: userType "user"),
  // so it is gated on its own procedure, never on the operate rule. "Ignore"
  // is gated inside the table. The server enforces both.
  const { isAuthenticated } = accessApi.useIsAuthenticated();
  const { allowed: muteAllowed } = accessApi.useProcedureAccess(
    AnomalyApi.contract.muteAnomalyNotification,
    { systemId: system.id },
  );
  const canMute = isAuthenticated && muteAllowed;

  const confirmedRead = anomalyClient.getAnomalies.useGatedQuery(
    { systemId: system.id, state: "anomaly", limit: 10 },
    { staleTime: 30_000 },
  );
  const possibleRead = anomalyClient.getAnomalies.useGatedQuery(
    { systemId: system.id, state: "suspicious", limit: 10 },
    { staleTime: 30_000 },
  );

  // The caller's own mutes (signed-in only): a missing read just shows every
  // value as unmuted, it never hides an anomaly.
  const mutes = readyData(
    anomalyClient.listAnomalyNotificationMutes.useGatedQuery(
      { systemId: system.id },
      { staleTime: 30_000 },
    ),
  );
  // Labels only: without them a row leaves the name out.
  const environments = readyData(
    catalogClient.listSystemEnvironments.useGatedQuery(
      { systemId: system.id },
      { staleTime: 30_000 },
    ),
  );
  const associations = readyData(
    healthCheckClient.getSystemAssociations.useGatedQuery(
      { systemId: system.id },
      { staleTime: 30_000 },
    ),
  );
  const environmentNames = React.useMemo(
    () => new Map((environments ?? []).map(({ id, name }) => [id, name])),
    [environments],
  );
  const checkNames = React.useMemo(
    () =>
      new Map(
        (associations ?? []).map((check) => [check.configurationId, check.configurationName]),
      ),
    [associations],
  );
  const mutedFields = React.useMemo(
    () => new Set((mutes ?? []).map((mute) => mute.fieldPath)),
    [mutes],
  );

  const mute = anomalyClient.muteAnomalyNotification.useMutation({
    toast: { fail: "Could not mute the notifications" },
  });
  const unmute = anomalyClient.unmuteAnomalyNotification.useMutation({
    toast: { fail: "Could not unmute the notifications" },
  });
  const isToggling = mute.isPending || unmute.isPending;

  // A caller who may not read anomalies gets nothing at all.
  if (confirmedRead.state === "denied" || possibleRead.state === "denied") {
    return <></>;
  }
  // A failed read is never shown as "no anomalies".
  for (const read of [confirmedRead, possibleRead]) {
    if (read.state !== "error") continue;
    return (
      <QueryErrorState
        error={read.error}
        resource="anomalies"
        onRetry={() => void read.refetch()}
      />
    );
  }
  if (confirmedRead.state !== "ready" || possibleRead.state !== "ready") {
    return <LoadingSkeleton kind="table" />;
  }

  const anomalies = [...confirmedRead.data, ...possibleRead.data];
  if (anomalies.length === 0) return <></>;

  // The empty path is the mute of the whole system.
  const systemMuted = mutedFields.has("");
  const toggleMute = ({ fieldPath }: { fieldPath: string }) => {
    const mutes = mutesOfField({ mutedPaths: mutedFields, fieldPath });
    for (const path of mutes) unmute.mutate({ systemId: system.id, fieldPath: path });
    if (mutes.length === 0) mute.mutate({ systemId: system.id, fieldPath });
  };
  const muteControl = (anomaly: AnomalyDto) => {
    if (!canMute || systemMuted) return;
    const muted =
      mutesOfField({ mutedPaths: mutedFields, fieldPath: anomaly.fieldPath }).length > 0;
    return (
      <Button
        variant="ghost"
        size="sm"
        disabled={isToggling}
        title={
          muted
            ? "Get notifications about this value again"
            : "You get no more notifications about this value"
        }
        onClick={() => toggleMute({ fieldPath: anomaly.fieldPath })}
      >
        {muted ? "Unmute" : "Mute"}
      </Button>
    );
  };

  return (
    <section aria-label="Anomalies" className="space-y-3">
      {canMute && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm text-muted-foreground">
            {systemMuted
              ? "You get no notifications about anomalies of this system."
              : "Values that are far from what is usual for this system."}
          </p>
          <Button
            variant="secondary"
            size="sm"
            disabled={isToggling}
            onClick={() => toggleMute({ fieldPath: "" })}
          >
            {systemMuted ? <Bell className="h-3.5 w-3.5" /> : <BellOff className="h-3.5 w-3.5" />}
            {systemMuted ? "Unmute" : "Mute all"}
          </Button>
        </div>
      )}
      <AnomalyTable
        anomalies={anomalies}
        nameBy="metric"
        checkNames={checkNames}
        environmentNames={environmentNames}
        rowControls={muteControl}
      />
    </section>
  );
};
