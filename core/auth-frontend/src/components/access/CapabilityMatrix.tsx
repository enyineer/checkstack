import React from "react";
import { AlertTriangle, Lock } from "lucide-react";
import { Badge, Button, Checkbox, Label } from "@checkstack/ui";
import type { CapabilityLevel } from "@checkstack/common";
import {
  describeLock,
  sectionToggleState,
  type MatrixRow,
  type MatrixSection,
} from "./capability-matrix.logic";

const LEVEL_LABEL: Record<CapabilityLevel, string> = {
  view: "View",
  operate: "Operate",
  edit: "Edit",
  admin: "Admin",
};

export interface CapabilityMatrixProps {
  sections: readonly MatrixSection[];
  onToggle: (params: { row: MatrixRow; on: boolean }) => void;
  onToggleSection: (params: { section: MatrixSection; on: boolean }) => void;
  /** Prefix for element ids, unique per matrix on a page. */
  idPrefix?: string;
  emptyText?: string;
}

/**
 * The capability matrix: one card per feature, one row per capability with its
 * title, a one-line description, a level badge and a checkbox. A locked row
 * says why (needed by another capability, or not yours to hand out); an
 * admin-level row carries a warning. Pure rendering: `buildCapabilityMatrix`
 * decides every state.
 */
export const CapabilityMatrix: React.FC<CapabilityMatrixProps> = ({
  sections,
  onToggle,
  onToggleSection,
  idPrefix = "cap",
  emptyText = "No capabilities match.",
}) => {
  if (sections.length === 0) {
    return <p className="text-sm text-muted-foreground">{emptyText}</p>;
  }
  return (
    <div className="flex flex-col gap-3">
      {sections.map((section) => {
        const state = sectionToggleState({ section });
        const hasFree = section.rows.some((row) => !row.lock);
        return (
          <section
            key={section.pluginId}
            aria-label={section.title}
            className="rounded-lg border border-border bg-card"
          >
            <header className="flex items-center justify-between gap-3 border-b border-border px-4 py-2.5">
              <div className="flex items-baseline gap-2">
                <h4 className="text-sm font-semibold text-foreground">
                  {section.title}
                </h4>
                <span className="text-xs tabular-nums text-muted-foreground">
                  {section.checkedCount} of {section.rows.length}
                </span>
              </div>
              {hasFree && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() =>
                    onToggleSection({ section, on: state !== "all" })
                  }
                >
                  {state === "all" ? "Clear all" : "Select all"}
                  <span className="sr-only"> in {section.title}</span>
                </Button>
              )}
            </header>
            <ul className="divide-y divide-border">
              {section.rows.map((row) => (
                <CapabilityRow
                  key={row.capability.id}
                  row={row}
                  idPrefix={idPrefix}
                  onToggle={onToggle}
                />
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
};

const CapabilityRow: React.FC<{
  row: MatrixRow;
  idPrefix: string;
  onToggle: CapabilityMatrixProps["onToggle"];
}> = ({ row, idPrefix, onToggle }) => {
  const inputId = `${idPrefix}-${row.capability.id}`;
  const locked = row.lock !== undefined;
  const reasonId = `${inputId}-reason`;
  return (
    <li className="flex items-start gap-3 px-4 py-3">
      <div className="pt-0.5">
        <Checkbox
          id={inputId}
          checked={row.checked}
          disabled={locked}
          aria-describedby={row.lock ? reasonId : undefined}
          onCheckedChange={(on) => onToggle({ row, on })}
        />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <Label
            htmlFor={inputId}
            className="leading-normal text-sm font-medium text-foreground"
          >
            {row.capability.title}
          </Label>
          <Badge variant="outline">{LEVEL_LABEL[row.capability.level]}</Badge>
          {row.adminLevel && (
            <span className="inline-flex items-center gap-1 text-xs font-medium text-status-degraded-text">
              <AlertTriangle className="h-3.5 w-3.5" aria-hidden />
              Admin-level: grant deliberately
            </span>
          )}
        </div>
        <p className="mt-0.5 text-xs text-muted-foreground">
          {row.capability.description}
        </p>
        {row.lock && row.lock.kind !== "read-only" && (
          <p
            id={reasonId}
            className="mt-1 flex items-center gap-1 text-xs text-muted-foreground"
          >
            <Lock className="h-3 w-3 shrink-0" aria-hidden />
            {describeLock({ lock: row.lock })}
          </p>
        )}
      </div>
    </li>
  );
};
