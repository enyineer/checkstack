import React from "react";
import { Link } from "react-router";
import type { AnomalyRule } from "@checkstack/anomaly-common";
import type { ReadScope } from "@checkstack/frontend-api";
import {
  healthCheckEditorSectionAnchor,
  healthcheckRoutes,
} from "@checkstack/healthcheck-common";
import { resolveRoute } from "@checkstack/common";
import {
  CountPill,
  EmptyState,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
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
 * The Rules tab: one row per health check with anomaly settings, per-system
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
  return (
    <div className="rounded-md border border-border bg-card">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Health check</TableHead>
            <TableHead>Settings</TableHead>
            <TableHead>Exceptions</TableHead>
            <TableHead>Open anomalies</TableHead>
            <TableHead className="text-right">
              <span className="sr-only">Actions</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rules.map((rule) => (
            <TableRow key={rule.configurationId}>
              <TableCell className="font-medium text-foreground">
                {checkNames.get(rule.configurationId) ?? "Health check"}
              </TableCell>
              <TableCell className="text-sm">
                {rule.hasTemplate ? rule.settingsSummary : "Default settings"}
              </TableCell>
              <TableCell className="text-sm text-muted-foreground">
                {exceptionText({ rule, systemNames })}
              </TableCell>
              <TableCell>
                <CountPill
                  problems={rule.activeAnomalyCount}
                  total={rule.activeAnomalyCount === 0 ? 0 : undefined}
                />
              </TableCell>
              <TableCell className="text-right">
                <Link
                  // The editor's "More" section holds "Anomaly defaults".
                  to={`${resolveRoute(healthcheckRoutes.routes.edit, {
                    configId: rule.configurationId,
                  })}#${healthCheckEditorSectionAnchor({ section: "more" })}`}
                  className="text-sm text-link hover:underline"
                >
                  Edit settings
                </Link>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
};
