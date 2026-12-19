import React from "react";
import {
  IMPACT_TYPE_LABELS,
  ImpactTypeSchema,
  type ImpactType,
} from "@checkstack/dependency-common";
import {
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Toggle,
} from "@checkstack/ui";
import { HealthCheckRulesEditor, type ScopeCell } from "./HealthCheckRulesEditor";

interface Props {
  /** Current impact type */
  impactType: ImpactType;
  /** Callback when impact type changes */
  onImpactTypeChange: (impactType: ImpactType) => void;
  /** Current transitive (multi-hop) setting */
  transitive: boolean;
  /** Callback when transitive setting changes */
  onTransitiveChange: (transitive: boolean) => void;
  /** The upstream system ID — needed for health check rules lookup */
  targetSystemId: string;
  /** Current scope cells */
  healthCheckRules: ScopeCell[];
  /** Callback when scope cells change */
  onHealthCheckRulesChange: (rules: ScopeCell[]) => void;
  /** Compact mode for tight layouts (e.g. map edge editor panel) */
  compact?: boolean;
}

/**
 * Shared form fields for editing a dependency edge.
 * Used by both the list editor (DependencyEditor) and the map edge editor panel.
 * Renders: impact type select, multi-hop toggle, and health check rules editor.
 */
export const DependencyEdgeForm: React.FC<Props> = ({
  impactType,
  onImpactTypeChange,
  transitive,
  onTransitiveChange,
  targetSystemId,
  healthCheckRules,
  onHealthCheckRulesChange,
  compact = false,
}) => {
  // Unique per-instance id: this form renders multiple times (the add panel
  // plus one per editing row), so a static id would collide.
  const impactId = React.useId();
  const impactHelpId = React.useId();
  return (
    <>
      <div className="space-y-2">
        <Label id={impactId} required>
          Impact
        </Label>
        <Select
          value={impactType}
          onValueChange={(value) => {
            const parsed = ImpactTypeSchema.safeParse(value);
            if (parsed.success) onImpactTypeChange(parsed.data);
          }}
        >
          <SelectTrigger aria-labelledby={impactId} aria-describedby={impactHelpId}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {ImpactTypeSchema.options.map((option) => (
              <SelectItem key={option} value={option}>
                {IMPACT_TYPE_LABELS[option].label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <p id={impactHelpId} className="text-xs text-muted-foreground">
          {IMPACT_TYPE_LABELS[impactType].description}
        </p>
      </div>
      <div className="flex items-center justify-between rounded-lg border border-border bg-card p-3">
        <div className="space-y-0.5">
          <Label>{compact ? "Multi-hop" : "Multi-hop propagation"}</Label>
          <p className="text-xs text-muted-foreground">
            {compact
              ? "Cascade failures transitively."
              : "Propagate status warnings through transitive dependency chains."}
          </p>
        </div>
        <Toggle
          checked={transitive}
          onCheckedChange={onTransitiveChange}
          aria-label="Enable multi-hop propagation"
        />
      </div>
      <HealthCheckRulesEditor
        targetSystemId={targetSystemId}
        rules={healthCheckRules}
        onChange={onHealthCheckRulesChange}
        compact={compact}
      />
    </>
  );
};
