import React from "react";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@checkstack/ui";
import type { CapabilityCatalog } from "@checkstack/auth-common";

/** A grouped dropdown of everything a role can allow. */
export const CapabilityPicker: React.FC<{
  catalog: CapabilityCatalog | undefined;
  /** `null` while no capability is picked. */
  value: string | null;
  onChange: (capabilityId: string) => void;
  id?: string;
}> = ({ catalog, value, onChange, id = "capability-picker" }) => (
  <Select value={value ?? null} onValueChange={onChange}>
    <SelectTrigger id={id} aria-label="Permission">
      <SelectValue placeholder="Choose a permission" />
    </SelectTrigger>
    <SelectContent>
      {(catalog?.groups ?? []).map((group) => (
        <SelectGroup key={group.title}>
          <SelectLabel>{group.title}</SelectLabel>
          {group.capabilities.map((capability) => (
            <SelectItem key={capability.id} value={capability.id}>
              {capability.title}
            </SelectItem>
          ))}
        </SelectGroup>
      ))}
    </SelectContent>
  </Select>
);
