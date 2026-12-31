import React from "react";
import { Link } from "react-router";
import { anomalyRoutes, type AnomalyRule } from "@checkstack/anomaly-common";
import type { ReadCoverage } from "@checkstack/frontend-api";
import {
  healthCheckEditorSectionAnchor,
  healthcheckRoutes,
} from "@checkstack/healthcheck-common";
import { resolveRoute } from "@checkstack/common";
import {
  DataTable,
  EmptyState,
  type ListColumns,
  standaloneLinkClass,
  cn,
  NoValue,
  NO_VALUE,
} from "@checkstack/ui";

interface AnomalyRulesTableProps {
  rules: AnomalyRule[];
  checkNames: ReadonlyMap<string, string>;
  systemNames: ReadonlyMap<string, string>;
  /**
   * What the rules read covers: `visible` when it is filtered to the health
   * checks the caller can read, so an empty table is not a global claim.
   */
  scope: ReadCoverage;
}

/** Up to three system names, then "+N more". */
function exceptionText({
  rule,
  systemNames,
}: {
  rule: AnomalyRule;
  systemNames: ReadonlyMap<string, string>;
}): string {
  if (rule.exceptions.length === 0) return NO_VALUE;
  const names = rule.exceptions.map(
    (exception) => systemNames.get(exception.systemId) ?? "Unknown system",
  );
  const shown = names.slice(0, 3).join(", ");
  return names.length > 3 ? `${shown} +${names.length - 3} more` : shown;
}

/**
 * The Settings tab: one row per health check with anomaly settings, per-system
 * exceptions or open anomalies. "Edit" opens the health check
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
            ? "No custom anomaly settings you can see"
            : "No custom anomaly settings yet"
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
  const checkName = (rule: AnomalyRule) =>
    checkNames.get(rule.configurationId) ?? "Health check";
  const settingsText = (rule: AnomalyRule) =>
    rule.hasTemplate ? rule.settingsSummary : "Default settings";
  const columns: ListColumns<AnomalyRule> = {
    name: { id: "check", text: checkName, to: editHref },
    facts: [
      {
        id: "settings",
        header: "Detection settings",
        priority: "high",
        card: true,
        width: "14rem",
        searchValue: settingsText,
        cell: (rule) => <span className="text-sm">{settingsText(rule)}</span>,
      },
      {
        id: "exceptions",
        header: "Exceptions",
        priority: "medium",
        card: true,
        width: "14rem",
        searchValue: (rule) => exceptionText({ rule, systemNames }),
        cell: (rule) => (
          <span className="text-sm text-muted-foreground">
            {exceptionText({ rule, systemNames })}
          </span>
        ),
      },
      {
        id: "open",
        header: "Open anomalies",
        priority: "high",
        card: true,
        width: "9rem",
        numeric: true,
        sortValue: (rule) => rule.activeAnomalyCount,
        cell: (rule) =>
          rule.activeAnomalyCount === 0 ? (
            <NoValue className="text-sm" />
          ) : (
            <Link
              to={`${resolveRoute(anomalyRoutes.routes.index)}?view=open`}
              className={cn(standaloneLinkClass, "text-sm")}
            >
              {rule.activeAnomalyCount} open
            </Link>
          ),
      },
    ],
    actions: (rule) => ({ primary: { kind: "edit", to: editHref(rule) } }),
  };
  return (
    <DataTable
      noun={{ singular: "health check", plural: "health checks" }}
      data={rules}
      columns={columns}
      getRowId={(rule) => rule.configurationId}
    />
  );
};
