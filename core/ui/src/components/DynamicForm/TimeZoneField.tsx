import React from "react";
import { listTimeZones } from "@checkstack/common";

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../Select";

/** The value of the "Not set" choice; never a zone id. */
const NOT_SET = "__not-set__";

/** A time zone picked from the list. The page that opens the form prefills it. */
export function TimeZoneField({
  id,
  value,
  isRequired,
  invalid,
  errorId,
  onChange,
}: {
  id: string;
  value: unknown;
  isRequired: boolean | undefined;
  invalid: boolean | undefined;
  errorId: string | undefined;
  onChange: (value: string | undefined) => void;
}) {
  const zone = typeof value === "string" && value !== "" ? value : undefined;
  const zones = React.useMemo(() => listTimeZones({ include: zone }), [zone]);

  return (
    <Select
      value={zone ?? NOT_SET}
      onValueChange={(next) => onChange(next === NOT_SET ? undefined : next)}
    >
      <SelectTrigger id={id} aria-invalid={invalid} aria-describedby={errorId}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {!isRequired && (
          <SelectItem value={NOT_SET} className="text-muted-foreground">
            Not set
          </SelectItem>
        )}
        {zones.map((option) => (
          <SelectItem key={option} value={option}>
            {option}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
