import React, { useState } from "react";
import { Lock } from "lucide-react";
import {
  Badge,
  Button,
  Checkbox,
  Disclosure,
  FactList,
  Label,
  SearchInput,
} from "@checkstack/ui";
import type { CapabilityLevel } from "@checkstack/common";
import {
  CAPABILITY_LEVELS,
  capabilityLevelLabel,
  describeLock,
  matrixTotals,
  sectionToggleState,
  setSectionSelection,
  toggleCapability,
  visibleSections,
  type MatrixRow,
  type MatrixSection,
} from "./capability-matrix.logic";

export interface CapabilityMatrixProps {
  /** Every section with every row; the matrix does the searching itself. */
  sections: readonly MatrixSection[];
  /** The permissions ticked directly. */
  selected: ReadonlySet<string>;
  onSelectedChange: (selected: ReadonlySet<string>) => void;
  /** Prefix for element ids, unique per matrix on a page. */
  idPrefix?: string;
}

/**
 * What a role allows: one closed line per feature with how much of it is
 * ticked, open where there is a choice already. The levels are explained once,
 * at the top. A row that cannot be changed says why. `buildCapabilityMatrix`
 * decides every state; nothing is stored until the page's own Save.
 */
export const CapabilityMatrix: React.FC<CapabilityMatrixProps> = ({
  sections,
  selected,
  onSelectedChange,
  idPrefix = "cap",
}) => {
  const [search, setSearch] = useState("");
  const [selectedOnly, setSelectedOnly] = useState(false);
  // What the reader opened or closed themselves; the rest follows the choice.
  const [toggled, setToggled] = useState<Readonly<Record<string, boolean>>>({});
  const filtering = search.trim() !== "" || selectedOnly;
  const shown = visibleSections({ sections, search, selectedOnly });
  const totals = matrixTotals({ sections });
  const usedLevels = CAPABILITY_LEVELS.filter(({ level }) =>
    sections.some((section) =>
      section.rows.some((row) => row.capability.level === level),
    ),
  );

  return (
    <div className="flex flex-col gap-3">
      <FactList
        size="sm"
        labelWidth="5rem"
        facts={usedLevels.map(({ label, meaning }) => ({ label, value: meaning }))}
      />
      <div className="flex flex-wrap items-center gap-3">
        <SearchInput
          className="w-full sm:w-72"
          what="permissions"
          value={search}
          onValueChange={setSearch}
        />
        <Label className="flex items-center gap-2 text-sm" htmlFor={`${idPrefix}-selected-only`}>
          <Checkbox
            id={`${idPrefix}-selected-only`}
            checked={selectedOnly}
            onCheckedChange={setSelectedOnly}
          />
          Selected only
        </Label>
      </div>
      {shown.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {search.trim() === "" ? "Nothing is selected yet." : "No permission matches your search."}
        </p>
      ) : (
        <div className="divide-y divide-border rounded-lg border border-border bg-card">
          {shown.map((section) => {
            const state = sectionToggleState({ section });
            const open = filtering || (toggled[section.title] ?? section.checkedCount > 0);
            const setOpen = (next: boolean) =>
              setToggled((current) => ({ ...current, [section.title]: next }));
            return (
              <section key={section.title} aria-label={section.title}>
                <Disclosure
                  variant="row"
                  label={section.title}
                  summary={`${section.checkedCount} of ${section.total}`}
                  open={open}
                  onOpenChange={setOpen}
                  trailing={
                    open && !filtering && section.rows.some((row) => !row.lock) ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          setOpen(true);
                          onSelectedChange(
                            setSectionSelection({ selected, section, on: state !== "all" }),
                          );
                        }}
                      >
                        {state === "all" ? "Clear all" : "Select all"}
                        <span className="sr-only"> in {section.title}</span>
                      </Button>
                    ) : undefined
                  }
                >
                  <ul className="divide-y divide-border border-t border-border">
                    {section.rows.map((row) => (
                      <CapabilityRow
                        key={row.capability.id}
                        row={row}
                        idPrefix={idPrefix}
                        onToggle={(on) => {
                          setOpen(true);
                          onSelectedChange(toggleCapability({ selected, row, on }));
                        }}
                      />
                    ))}
                  </ul>
                </Disclosure>
              </section>
            );
          })}
        </div>
      )}
      <p className="text-sm text-muted-foreground" aria-live="polite">
        {totals}
      </p>
    </div>
  );
};

/** The level of a permission; administrator rights stand out in amber. */
export const CapabilityLevelBadge: React.FC<{ level: CapabilityLevel }> = ({ level }) => (
  <Badge
    variant="outline"
    size="sm"
    className={level === "admin" ? "text-status-degraded-text" : undefined}
  >
    {capabilityLevelLabel({ level })}
  </Badge>
);

const CapabilityRow: React.FC<{
  row: MatrixRow;
  idPrefix: string;
  onToggle: (on: boolean) => void;
}> = ({ row, idPrefix, onToggle }) => {
  const inputId = `${idPrefix}-${row.capability.id}`;
  const locked = row.lock !== undefined;
  const reasonId = `${inputId}-reason`;
  return (
    <li className="flex items-start gap-3 px-4 py-2.5">
      <div className="pt-0.5">
        <Checkbox
          id={inputId}
          checked={row.checked}
          disabled={locked}
          aria-describedby={row.lock ? reasonId : undefined}
          onCheckedChange={onToggle}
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
          <CapabilityLevelBadge level={row.capability.level} />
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
