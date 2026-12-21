import React from "react";
import { pluginIconSchema, type PluginIcon } from "@checkstack/common";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DynamicIcon,
  Input,
  cn,
} from "@checkstack/ui";
import { Activity, LayoutGrid, Search } from "lucide-react";
import { featuredChoices, groupedChoices, rovingChipIndex, type TypeChoice } from "./type-choices.logic";

function ChoiceIcon({ icon }: { icon: PluginIcon | undefined }): React.ReactElement {
  const parsed = pluginIconSchema.safeParse(icon);
  return (
    <DynamicIcon
      name={parsed.success ? parsed.data : undefined}
      fallback={Activity}
      className="h-4 w-4 shrink-0 text-muted-foreground"
    />
  );
}

export interface TypeChipsProps {
  choices: ReadonlyArray<TypeChoice>;
  /** The key of the picked choice. */
  selectedKey: string | undefined;
  onPick: (choice: TypeChoice) => void;
  disabled?: boolean;
}

/**
 * "What to check": the featured check types as chips, plus "More types"
 * with the searchable catalog grouped by category. All of it comes from the
 * installed strategies' `templates`.
 */
export function TypeChips({ choices, selectedKey, onPick, disabled }: TypeChipsProps): React.ReactElement {
  const [moreOpen, setMoreOpen] = React.useState(false);
  const featured = featuredChoices(choices);
  // A picked type that is not featured still shows as a chip.
  const picked = choices.find((choice) => choice.key === selectedKey);
  const chips = picked && !featured.some((choice) => choice.key === picked.key) ? [...featured, picked] : featured;
  // Roving tabindex: ONE tab stop (the picked chip, else the first); arrows move.
  const selectedIndex = chips.findIndex((choice) => choice.key === selectedKey);
  const [focusIndex, setFocusIndex] = React.useState(Math.max(0, selectedIndex));
  const tabStop = Math.min(focusIndex, Math.max(0, chips.length - 1));
  const chipRefs = React.useRef<Array<HTMLButtonElement | null>>([]);
  const idPrefix = React.useId();
  const onKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
    const next = rovingChipIndex({ key: event.key, current: index, count: chips.length });
    if (next === undefined) return;
    event.preventDefault();
    setFocusIndex(next);
    chipRefs.current[next]?.focus();
  };
  return (
    <div className="space-y-2">
      <div role="radiogroup" aria-label="Check type" className="flex flex-wrap items-center gap-2">
        {chips.map((choice, index) => {
          const selected = choice.key === selectedKey;
          const descriptionId = `${idPrefix}-${index}-description`;
          return (
            <button
              key={choice.key}
              ref={(element) => {
                chipRefs.current[index] = element;
              }}
              type="button"
              role="radio"
              aria-checked={selected}
              // The accessible name is the visible label; the description describes it.
              aria-label={choice.label}
              {...(choice.description ? { "aria-describedby": descriptionId } : {})}
              tabIndex={index === tabStop ? 0 : -1}
              disabled={disabled}
              title={choice.description}
              onKeyDown={(event) => onKeyDown(event, index)}
              onFocus={() => setFocusIndex(index)}
              onClick={() => onPick(choice)}
              className={cn(
                "flex items-center gap-2 rounded-md border px-3 py-2 text-sm transition-colors disabled:opacity-50",
                selected
                  ? "border-primary bg-surface-inset text-foreground"
                  : "border-border bg-card text-foreground hover:bg-hover",
              )}
            >
              <ChoiceIcon icon={choice.icon} />
              {choice.label}
              {choice.description && (
                <span id={descriptionId} hidden>
                  {choice.description}
                </span>
              )}
            </button>
          );
        })}
      </div>
      {/* What the picked type checks, in a line (hovering a chip shows the same). */}
      {picked?.description && <p className="text-sm text-muted-foreground">{picked.description}</p>}
      {/* Quiet, outside the radio group: the featured types come first. */}
      <Button variant="link" size="sm" className="h-auto px-0" onClick={() => setMoreOpen(true)} disabled={disabled}>
        <LayoutGrid className="mr-1.5 h-4 w-4" aria-hidden />
        More types
      </Button>
      <MoreTypesDialog
        open={moreOpen}
        onOpenChange={setMoreOpen}
        choices={choices}
        selectedKey={selectedKey}
        onPick={(choice) => {
          setMoreOpen(false);
          onPick(choice);
        }}
      />
    </div>
  );
}

function MoreTypesDialog({
  open,
  onOpenChange,
  choices,
  selectedKey,
  onPick,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  choices: ReadonlyArray<TypeChoice>;
  selectedKey: string | undefined;
  onPick: (choice: TypeChoice) => void;
}): React.ReactElement {
  const [query, setQuery] = React.useState("");
  const groups = groupedChoices({ choices, query });
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>Choose what to check</DialogTitle>
          <DialogDescription>Every check type installed on this instance.</DialogDescription>
        </DialogHeader>
        <div className="relative">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input
            aria-label="Search check types"
            placeholder="Search check types"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            className="pl-9"
            autoFocus
          />
        </div>
        <div className="max-h-[60dvh] space-y-5 overflow-y-auto pr-1">
          {groups.length === 0 && (
            <p className="py-8 text-center text-sm text-muted-foreground">No check type matches your search.</p>
          )}
          {groups.map((group) => (
            <section key={group.category} className="space-y-2">
              <h3 className="text-xs font-medium text-muted-foreground">{group.label}</h3>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {group.choices.map((choice) => (
                  <button
                    key={choice.key}
                    type="button"
                    onClick={() => onPick(choice)}
                    className={cn(
                      "flex items-start gap-3 rounded-md border bg-card p-3 text-left hover:bg-hover",
                      choice.key === selectedKey ? "border-primary" : "border-border",
                    )}
                  >
                    <ChoiceIcon icon={choice.icon} />
                    <span className="min-w-0">
                      <span className="block text-sm font-medium">{choice.label}</span>
                      {choice.description && (
                        <span className="line-clamp-2 block text-xs text-muted-foreground">{choice.description}</span>
                      )}
                    </span>
                  </button>
                ))}
              </div>
            </section>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
