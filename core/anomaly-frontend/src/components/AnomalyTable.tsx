import React from "react";
import { usePluginClient } from "@checkstack/frontend-api";
import {
  AnomalyApi,
  anomalyStateToKind,
  describeAnomalyReading,
  parseFieldPath,
  type AnomalyDto,
} from "@checkstack/anomaly-common";
import { catalogRoutes } from "@checkstack/catalog-common";
import { healthcheckRoutes } from "@checkstack/healthcheck-common";
import { resolveRoute } from "@checkstack/common";
import { Button, DataTable, timeColumn, type ListColumns } from "@checkstack/ui";
import { anomalyStateWord, describeFactor } from "../pages/anomaliesPage.logic";

/** Only a confirmed anomaly can be ignored (the backend refuses the rest); an ignored one can be brought back. */
const canBeIgnored = (anomaly: AnomalyDto): boolean =>
  anomaly.state === "anomaly" || (anomaly.suppressedAt !== null && anomaly.state !== "recovered");

/** "Ignore" / "Stop ignoring" for one row, gated on the contract. */
const IgnoreAction: React.FC<{ anomaly: AnomalyDto }> = ({ anomaly }) => {
  const client = usePluginClient(AnomalyApi);
  const gateInput = { systemId: anomaly.systemId };
  const ignore = client.suppressAnomaly.useGatedMutation({
    toast: { fail: "Could not ignore the anomaly" },
    gateInput,
  });
  const stopIgnoring = client.unsuppressAnomaly.useGatedMutation({
    toast: { fail: "Could not stop ignoring the anomaly" },
    gateInput,
  });
  const input = { systemId: anomaly.systemId, anomalyId: anomaly.id };

  if (anomaly.suppressedAt !== null) {
    if (!stopIgnoring.allowed) return <></>;
    return (
      <Button
        variant="ghost"
        size="sm"
        disabled={stopIgnoring.isPending}
        onClick={() => stopIgnoring.mutate(input)}
      >
        Stop ignoring
      </Button>
    );
  }
  if (!ignore.allowed) return <></>;
  return (
    <Button
      variant="ghost"
      size="sm"
      title="Hide it for everyone until the value changes again"
      disabled={ignore.isPending}
      onClick={() => ignore.mutate(input)}
    >
      Ignore
    </Button>
  );
};

interface AnomalyTableProps {
  anomalies: AnomalyDto[];
  /**
   * What names a row. `system` on the Anomalies page, `metric` on the page of
   * one system, where every row would have the same system.
   */
  nameBy: "system" | "metric";
  systemNames?: ReadonlyMap<string, string>;
  checkNames: ReadonlyMap<string, string>;
  environmentNames: ReadonlyMap<string, string>;
  /** Further buttons of a row, before "Ignore". */
  rowControls?: (anomaly: AnomalyDto) => React.ReactNode;
}

const metricLabel = (anomaly: AnomalyDto) => {
  const field = parseFieldPath(anomaly.fieldPath);
  return field.source ? `${field.label} · ${field.source}` : field.label;
};

/**
 * The anomalies of the Anomalies page and of a system's Anomalies tab: status,
 * what it is about, the value next to its usual one, since when, and what can
 * be done. On a phone each row is a card with the same content.
 */
export const AnomalyTable: React.FC<AnomalyTableProps> = ({
  anomalies,
  nameBy,
  systemNames,
  checkNames,
  environmentNames,
  rowControls,
}) => {
  const checkName = (anomaly: AnomalyDto) =>
    checkNames.get(anomaly.configurationId) ?? "Health check";
  const environmentName = (anomaly: AnomalyDto) =>
    anomaly.environmentId ? environmentNames.get(anomaly.environmentId) : undefined;

  const columns: ListColumns<AnomalyDto> = {
    status: {
      id: "state",
      value: (anomaly) => ({
        status: anomalyStateToKind({ state: anomaly.state }),
        word: anomalyStateWord({ anomaly }),
      }),
    },
    name:
      nameBy === "system"
        ? {
            id: "system",
            nameOf: "System",
            text: (anomaly) => systemNames?.get(anomaly.systemId) ?? "Unknown system",
            to: (anomaly) =>
              resolveRoute(catalogRoutes.routes.systemDetail, { systemId: anomaly.systemId }),
            description: environmentName,
          }
        : {
            id: "metric",
            nameOf: "What is unusual",
            text: metricLabel,
            to: (anomaly) =>
              resolveRoute(healthcheckRoutes.routes.historyDetail, {
                systemId: anomaly.systemId,
                configId: anomaly.configurationId,
              }),
            description: environmentName,
          },
    facts: [
      {
        id: "check",
        header: "Health check",
        priority: "high",
        card: true,
        width: "14rem",
        cell: (anomaly) => (
          <>
            <div className="text-foreground">{checkName(anomaly)}</div>
            {nameBy === "system" && (
              <div className="text-xs text-muted-foreground">{metricLabel(anomaly)}</div>
            )}
          </>
        ),
      },
      {
        id: "value",
        header: "Value",
        priority: "high",
        card: true,
        width: "15rem",
        cell: (anomaly) => (
          <span className="numeric text-sm" title={describeFactor({ anomaly })}>
            {describeAnomalyReading({
              fieldPath: anomaly.fieldPath,
              observedValue: anomaly.observedValue,
              baselineValue: anomaly.baselineValue,
            })}
            {anomaly.kind === "drift" && (
              <span className="text-muted-foreground"> (slow change)</span>
            )}
          </span>
        ),
      },
      timeColumn({
        id: "started",
        header: "Started",
        value: (anomaly) => anomaly.startedAt,
        priority: "low",
      }),
    ],
    actions: (anomaly) => {
      const more = rowControls?.(anomaly);
      const ignorable = canBeIgnored(anomaly);
      // A row without buttons gets no empty strip for them on a phone card.
      if (!more && !ignorable) return {};
      return {
        controls: (
          <>
            {more}
            {ignorable && <IgnoreAction anomaly={anomaly} />}
          </>
        ),
      };
    },
  };

  return (
    <DataTable
      noun={{ singular: "anomaly", plural: "anomalies" }}
      data={anomalies}
      columns={columns}
      getRowId={(anomaly) => anomaly.id}
      // One page of a longer list: sorting and searching would only reorder
      // and filter that page.
      sortable={false}
      searchable={false}
    />
  );
};
