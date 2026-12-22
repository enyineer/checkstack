import React from "react";
import {
  Button,
  cn,
  Input,
  Panel,
  SegmentedControl,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@checkstack/ui";
import { GroupModeSchema, type RuleSeverity } from "@checkstack/common";
import { Layers, Plus } from "lucide-react";
import { VerdictChip, inlineInput, inlineTrigger } from "./RuleControls";
import { moveKeyHandler, RowButtons, SEVERITY_OPTIONS, SeverityChip, type RowFrame } from "./RuleRow";
import { GROUP_MODE_HINTS, GROUP_MODE_LABELS, type GroupInput } from "./rule-tree.logic";
import type { ItemVerdict } from "./rule-verdict.logic";

export interface GroupBlockProps {
  group: GroupInput;
  frame: RowFrame;
  onChange: (patch: Partial<Pick<GroupInput, "mode" | "label" | "severity">>) => void;
  onAddMember: () => void;
  canAddMember: boolean;
  canDuplicate: boolean;
  verdict?: ItemVerdict;
  stale: boolean;
  /** The member rows. */
  children: React.ReactNode;
}

/**
 * A group of rules: "All of these" / "Any of these" / "None of these", with
 * an optional name and its own severity (members inherit it). One nesting
 * level: a group holds rules only.
 */
export function GroupBlock({
  group,
  frame,
  onChange,
  onAddMember,
  canAddMember,
  canDuplicate,
  verdict,
  stale,
  children,
}: GroupBlockProps): React.ReactElement {
  const headingId = `${frame.domId}-heading`;
  const modeId = `${frame.domId}-mode`;
  return (
    <div
      ref={(element) => frame.registerControl(`${frame.rowId}:row`, element)}
      tabIndex={-1}
      role="group"
      aria-labelledby={headingId}
      onKeyDownCapture={moveKeyHandler(frame)}
      data-group-id={frame.rowId}
      className={cn(
        "bg-surface-inset px-3 py-2 outline-none",
        frame.highlighted && "ring-2 ring-inset ring-primary",
      )}
    >
      <div className="flex flex-wrap items-center gap-1.5">
        <Layers className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden />
        <span id={headingId} className="sr-only">
          {`${group.label ? `${group.label}: ` : ""}${GROUP_MODE_LABELS[group.mode]} these`}
        </span>
        {frame.readOnly ? (
          <span className="text-sm font-medium">
            {group.label ? `${group.label}: ` : ""}
            {GROUP_MODE_LABELS[group.mode]} these
          </span>
        ) : (
          <>
            <Select
              value={group.mode}
              onValueChange={(value) => {
                const mode = GroupModeSchema.safeParse(value);
                if (mode.success) onChange({ mode: mode.data });
              }}
            >
              <SelectTrigger
                id={modeId}
                ref={(element) => frame.registerControl(`${frame.rowId}:mode`, element)}
                className={inlineTrigger}
                aria-label="Group mode"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {GroupModeSchema.options.map((mode) => (
                  <SelectItem key={mode} value={mode}>
                    {GROUP_MODE_LABELS[mode]} these
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <span className="text-xs text-muted-foreground">({GROUP_MODE_HINTS[group.mode]})</span>
            <Input
              value={group.label ?? ""}
              onChange={(event) => onChange({ label: event.target.value })}
              placeholder="Name (optional)"
              aria-label="Group name (optional)"
              maxLength={200}
              className={cn(inlineInput, "w-40")}
            />
          </>
        )}
        <SeverityChip severity={group.severity} />
        {verdict && <VerdictChip verdict={verdict} stale={stale} />}
        <RowButtons frame={frame} noun="group" canDuplicate={canDuplicate} />
      </div>

      {frame.moreOpen && !frame.readOnly && (
        <Panel
          id={`${frame.domId}-more`}
          padding="none"
          className="mt-2 flex flex-wrap items-center gap-2 px-3 py-2 text-sm"
        >
          <span className="text-muted-foreground">When this group fails, the run is</span>
          <SegmentedControl
            ariaLabel="When this group fails, the run is"
            size="sm"
            options={SEVERITY_OPTIONS}
            value={group.severity ?? "unhealthy"}
            onValueChange={(severity: RuleSeverity) => onChange({ severity })}
          />
          <span className="text-xs text-muted-foreground">Rules in the group use this.</span>
        </Panel>
      )}

      <ol className="mt-2 divide-y divide-border overflow-hidden rounded border border-border bg-card">{children}</ol>

      {!frame.readOnly && (
        <Button type="button" variant="ghost" size="sm" className="mt-1" onClick={onAddMember} disabled={!canAddMember}>
          <Plus className="mr-1.5 h-3.5 w-3.5" />
          Add rule to this group
        </Button>
      )}
    </div>
  );
}
