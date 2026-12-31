import React from "react";
import { Chip } from "@checkstack/ui";
import { MembershipChips } from "../manage/MembershipChips";
import { splitGroupChips } from "./systemsTable.logic";

/**
 * The groups of one system in the Systems list: the first few by name, and
 * "+11 more" that opens the whole list, so a row never grows with its groups.
 */
export const GroupList: React.FC<{ groups: readonly { id: string; name: string }[] }> = ({ groups }) => {
  const { shown, moreCount } = splitGroupChips({ groups });
  return (
    <ul className="flex flex-wrap items-center gap-1" data-testid="system-groups">
      {shown.map((group) => (
        <li key={group.id}>
          <Chip>
            <span className="block max-w-32 truncate">{group.name}</span>
          </Chip>
        </li>
      ))}
      {moreCount > 0 && (
        <li>
          <MembershipChips
            noun={{ one: "group", many: "groups" }}
            assigned={groups.map((group) => ({ id: group.id, label: group.name }))}
            triggerText={`+${moreCount} more`}
          />
        </li>
      )}
    </ul>
  );
};
