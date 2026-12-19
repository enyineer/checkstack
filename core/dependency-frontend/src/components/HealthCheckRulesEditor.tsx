import React, { useState } from "react";
import { readyData, usePluginClient } from "@checkstack/frontend-api";
import { HealthCheckApi } from "@checkstack/healthcheck-common";
import { CatalogApi } from "@checkstack/catalog-common";
import {
  IMPACT_TYPE_LABELS,
  ImpactTypeSchema,
  type ImpactType,
} from "@checkstack/dependency-common";
import {
  Badge,
  Button,
  FormError,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@checkstack/ui";
import { Plus, Trash, ChevronDown, ChevronUp, Filter } from "lucide-react";
import {
  ANY_SCOPE,
  scopeAxisId,
  scopeAxisValue,
  scopeCellErrors,
  type ScopeCell,
} from "./dependencyEditor.logic";

export type { ScopeCell } from "./dependencyEditor.logic";

interface Props {
  /** The upstream (target) system ID to scope against. */
  targetSystemId: string;
  /** Current scope cells. */
  rules: ScopeCell[];
  /** Callback when cells change. */
  onChange: (rules: ScopeCell[]) => void;
  /** Compact mode for tight layouts like the map edge editor. */
  compact?: boolean;
}

interface ScopeOption {
  id: string;
  name: string;
}

/**
 * Editor for a dependency's scope matrix. Each row pins the watched slice of
 * the target to a specific check and/or environment (or "Any") and gives it a
 * severity. With no rows, the dependency watches the target's overall health
 * (any check, any environment) - the default behaviour.
 *
 * The check and environment lists are the TARGET system's own (its check
 * assignments and environments, read through the system's read scope), never
 * every check or environment on the platform.
 */
export const HealthCheckRulesEditor: React.FC<Props> = ({
  targetSystemId,
  rules,
  onChange,
  compact = false,
}) => {
  const [expanded, setExpanded] = useState(rules.length > 0);

  const healthCheckClient = usePluginClient(HealthCheckApi);
  const catalogClient = usePluginClient(CatalogApi);

  // Picker options only: without ready options the optional scope editor
  // stays hidden and the edge applies to every check and environment.
  const associations = readyData(
    healthCheckClient.getSystemAssociations.useGatedQuery(
      { systemId: targetSystemId },
      { enabled: !!targetSystemId },
    ),
  );
  const environments = readyData(
    catalogClient.listSystemEnvironments.useGatedQuery(
      { systemId: targetSystemId },
      { enabled: !!targetSystemId },
    ),
  );

  const checks: ScopeOption[] = (associations ?? []).map((check) => ({
    id: check.configurationId,
    name: check.configurationName,
  }));
  const targetEnvironments: ScopeOption[] = (environments ?? []).map((env) => ({
    id: env.id,
    name: env.name,
  }));
  const rowErrors = scopeCellErrors({ cells: rules });

  const canScope = checks.length > 0 || targetEnvironments.length > 0;

  const updateCell = (index: number, patch: Partial<ScopeCell>) => {
    onChange(rules.map((r, i) => (i === index ? { ...r, ...patch } : r)));
  };

  const addCell = () => {
    onChange([
      ...rules,
      { healthCheckId: null, environmentId: null, overrideImpactType: "critical" },
    ]);
  };

  const removeCell = (index: number) => {
    onChange(rules.filter((_, i) => i !== index));
  };

  if (!canScope) {
    return;
  }

  return (
    <div
      className={`rounded-lg border border-border ${compact ? "p-2" : "p-3"} bg-surface-inset`}
    >
      <button
        type="button"
        className="flex items-center justify-between w-full text-left"
        aria-expanded={expanded}
        onClick={() => setExpanded(!expanded)}
      >
        <div className="flex items-center gap-2">
          <Filter className="h-3.5 w-3.5 text-muted-foreground" />
          <span className={`font-medium ${compact ? "text-xs" : "text-sm"}`}>
            Scope (check / environment)
          </span>
          {rules.length > 0 && (
            <Badge variant="outline" className="text-xs h-5">
              {rules.length}
            </Badge>
          )}
        </div>
        {expanded ? (
          <ChevronUp className="h-3.5 w-3.5 text-muted-foreground" />
        ) : (
          <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" />
        )}
      </button>

      {expanded && (
        <div className="mt-2 space-y-2">
          <p className="text-xs text-muted-foreground">
            Narrow this dependency to a specific check and/or environment of the
            upstream system, each with its own severity. With no rows, it
            watches any check in any environment.
          </p>

          {rules.map((cell, index) => (
            <ScopeCellRow
              key={index}
              cell={cell}
              checks={checks}
              environments={targetEnvironments}
              error={rowErrors.get(index)}
              onChange={(patch) => updateCell(index, patch)}
              onRemove={() => removeCell(index)}
            />
          ))}

          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="h-7 text-xs"
            onClick={addCell}
          >
            <Plus className="h-3.5 w-3.5 mr-1" />
            Add scope
          </Button>

          {rules.length === 0 && (
            <p className="text-xs text-muted-foreground italic">
              No scopes - this dependency watches any check in any environment.
            </p>
          )}
        </div>
      )}
    </div>
  );
};

/**
 * One scope row: check, environment and severity as labelled Selects, with
 * the row's inline error (e.g. a second row on the same slice).
 */
function ScopeCellRow({
  cell,
  checks,
  environments,
  error,
  onChange,
  onRemove,
}: {
  cell: ScopeCell;
  checks: ScopeOption[];
  environments: ScopeOption[];
  error: string | undefined;
  onChange: (patch: Partial<ScopeCell>) => void;
  onRemove: () => void;
}) {
  const errorId = React.useId();
  return (
    <div
      className="space-y-1 rounded border border-border bg-surface p-2"
      aria-invalid={error ? true : undefined}
      aria-describedby={error ? errorId : undefined}
    >
      <div className="flex flex-wrap items-center gap-2">
        <AxisSelect
          ariaLabel="Health check"
          anyLabel="Any check"
          value={scopeAxisValue({ id: cell.healthCheckId })}
          options={checks}
          onChange={(value) =>
            onChange({ healthCheckId: scopeAxisId({ value }) })
          }
        />
        <AxisSelect
          ariaLabel="Environment"
          anyLabel="Any environment"
          value={scopeAxisValue({ id: cell.environmentId })}
          options={environments}
          onChange={(value) =>
            onChange({ environmentId: scopeAxisId({ value }) })
          }
        />
        <Select
          value={cell.overrideImpactType}
          onValueChange={(value) => {
            const parsed = ImpactTypeSchema.safeParse(value);
            if (parsed.success) onChange({ overrideImpactType: parsed.data });
          }}
        >
          <SelectTrigger controlSize="sm" aria-label="Severity" className="w-auto min-w-24 text-xs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {ImpactTypeSchema.options.map((impactType: ImpactType) => (
              <SelectItem key={impactType} value={impactType}>
                {IMPACT_TYPE_LABELS[impactType].label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="h-6 w-6"
          aria-label="Remove scope row"
          onClick={onRemove}
        >
          <Trash className="h-3 w-3 text-destructive" />
        </Button>
      </div>
      <FormError id={errorId} className="text-xs">
        {error}
      </FormError>
    </div>
  );
}

function AxisSelect({
  ariaLabel,
  anyLabel,
  value,
  options,
  onChange,
}: {
  ariaLabel: string;
  anyLabel: string;
  value: string;
  options: ScopeOption[];
  onChange: (value: string) => void;
}) {
  // A cell that names a check/environment the target no longer has keeps it
  // visible (by id) instead of silently snapping back to "any".
  const unknown =
    value !== ANY_SCOPE && !options.some((option) => option.id === value);
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger controlSize="sm" aria-label={ariaLabel} className="min-w-24 flex-1 text-xs">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={ANY_SCOPE}>{anyLabel}</SelectItem>
        {unknown && (
          <SelectItem value={value}>{`No longer on this system (${value.slice(0, 8)})`}</SelectItem>
        )}
        {options.map((option) => (
          <SelectItem key={option.id} value={option.id}>
            {option.name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
