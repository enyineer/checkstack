import React from "react";
import { Link } from "react-router";
import { anomalyRoutes, type AnomalyRule } from "@checkstack/anomaly-common";
import type { ReadScope } from "@checkstack/frontend-api";
import {
  healthCheckEditorSectionAnchor,
  healthcheckRoutes,
} from "@checkstack/healthcheck-common";
import { resolveRoute } from "@checkstack/common";
import {
  DataTable,
  EmptyState,
  Panel,
  type DataTableColumn,
} from "@checkstack/ui";

interface AnomalyRulesTableProps {
  rules: AnomalyRule[];
  checkNames: ReadonlyMap<string, string>;
  systemNames: ReadonlyMap<string, string>;
  /**
   * What the rules read covers: `visible` when it is filtered to the health
   * checks the caller can read, so an empty table is not a global claim.
   */
  scope: ReadScope;
}

/** Up to three system names, then "+N more". */
function exceptionText({
  rule,
  systemNames,
}: {
  rule: AnomalyRule;
  systemNames: ReadonlyMap<string, string>;
}): string {
  if (rule.exceptions.length === 0) return "None";
  const names = rule.exceptions.map(
    (exception) => systemNames.get(exception.systemId) ?? "Unknown system",
  );
  const shown = names.slice(0, 3).join(", ");
  return names.length > 3 ? `${shown} +${names.length - 3} more` : shown;
}

/**
 * The Settings tab: one row per health check with anomaly settings, per-system
 * exceptions or open anomalies. "Edit settings" opens the health check
 * editor on its "Anomaly defaults" node, where the settings form lives.
 */
export const AnomalyRulesTable: React.FC<AnomalyRulesTableProps> = ({
  rules,
  checkNames,
  systemNames,
  scope,
}) => {
  if (rules.length === 0) {
    return (
      <EmptyState
        title={
          scope === "visible"
            ? "No anomaly rules you can see"
            : "No anomaly rules yet"
        }
        description={
          scope === "visible"
            ? "The health checks you can read use the default anomaly settings. Open a health check and select Anomaly defaults to tune its sensitivity or add per-system exceptions."
            : "Every health check uses the default anomaly settings. Open a health check and select Anomaly defaults to tune its sensitivity or add per-system exceptions."
        }
      />
    );
  }
  const editHref = (rule: AnomalyRule) =>
    // The editor's "More" section holds "Anomaly defaults".
    `${resolveRoute(healthcheckRoutes.routes.edit, {
      configId: rule.configurationId,
    })}#${healthCheckEditorSectionAnchor({ section: "more" })}`;
  const columns: DataTableColumn<AnomalyRule>[] = [
    {
      id: "check",
      header: "Health check",
      cellClassName: "font-medium text-foreground",
      cell: (rule) => checkNames.get(rule.configurationId) ?? "Health check",
    },
    {
      id: "settings",
      header: "Detection settings",
      cell: (rule) => (
        <span className="text-sm">
          {rule.hasTemplate ? rule.settingsSummary : "Default settings"}
        </span>
      ),
    },
    {
      id: "exceptions",
      header: "Exceptions",
      cell: (rule) => (
        <span className="text-sm text-muted-foreground">
          {exceptionText({ rule, systemNames })}
        </span>
      ),
    },
    {
      id: "open",
      header: "Open anomalies",
      cell: (rule) =>
        rule.activeAnomalyCount === 0 ? (
          <span className="text-sm text-muted-foreground">None</span>
        ) : (
          <Link
            to={`${resolveRoute(anomalyRoutes.routes.index)}?view=open`}
            className="text-sm text-link hover:underline"
          >
            {rule.activeAnomalyCount} open
          </Link>
        ),
    },
    {
      id: "actions",
      header: <span className="sr-only">Actions</span>,
      headClassName: "text-right",
      cellClassName: "text-right",
      cell: (rule) => (
        <Link
          to={editHref(rule)}
          className="whitespace-nowrap text-sm text-link hover:underline"
        >
          Edit settings
        </Link>
      ),
    },
  ];
  return (
    <DataTable
      noun={{ singular: "rule", plural: "rules" }}
      data={rules}
      columns={columns}
      getRowId={(rule) => rule.configurationId}
      renderMobileCard={(rule) => (
        <Panel>
          <div className="font-medium text-foreground">
            {checkNames.get(rule.configurationId) ?? "Health check"}
          </div>
          <div className="mt-1 text-sm">
            {rule.hasTemplate ? rule.settingsSummary : "Default settings"}
          </div>
          <div className="mt-1 text-xs text-muted-foreground">
            Exceptions: {exceptionText({ rule, systemNames })}
            {rule.activeAnomalyCount > 0 &&
              ` · ${rule.activeAnomalyCount} open`}
          </div>
          <Link
            to={editHref(rule)}
            className="mt-2 inline-block text-sm text-link hover:underline"
          >
            Edit settings
          </Link>
        </Panel>
      )}
    />
  );
};
