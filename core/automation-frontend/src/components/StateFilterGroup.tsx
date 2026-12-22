import React from "react";
import { SegmentedControl } from "@checkstack/ui";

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
    <SegmentedControl
      wrap
      size="sm"
      ariaLabel={ariaLabel}
      options={options}
      value={value}
      onValueChange={onValueChange}
    />
  );
}
