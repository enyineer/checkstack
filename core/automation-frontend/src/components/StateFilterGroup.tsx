import React from "react";
import { Button, cn } from "@checkstack/ui";

/**
 * A compact pill group for a short list of states, styled like the facet
 * filters of the runs table so the Artifacts and Runs pages read the same.
 */
export function StateFilterGroup<TValue extends string>({
  ariaLabel,
  options,
  value,
  onValueChange,
}: {
  ariaLabel: string;
  options: readonly { value: TValue; label: string }[];
  value: TValue;
  onValueChange: (value: TValue) => void;
}): React.ReactElement {
  return (
    <div
      className="flex w-fit max-w-full flex-wrap items-center gap-1 rounded-md border border-border bg-surface-inset p-0.5"
      role="group"
      aria-label={ariaLabel}
    >
      {options.map((option) => {
        const active = option.value === value;
        return (
          <Button
            key={option.value}
            type="button"
            size="sm"
            variant={active ? "secondary" : "ghost"}
            aria-pressed={active}
            onClick={() => onValueChange(option.value)}
            className={cn("h-7 border px-2 text-xs", !active && "border-transparent")}
          >
            {option.label}
          </Button>
        );
      })}
    </div>
  );
}
