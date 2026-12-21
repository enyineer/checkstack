import React, { useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { Badge, Checkbox, FormError, Input, Label, cn } from "@checkstack/ui";
import type {
  StatusWidgetEditorPartProps,
  WidgetEditorPartValue,
  eventFeedScopeEditorPart,
} from "@checkstack/status-page-common";
import {
  toggleScopeGroup,
  toggleScopeSystem,
  isSystemInScope,
  setScopeLabel,
} from "./event-feed-scope.logic";

type ScopeValue = WidgetEditorPartValue<typeof eventFeedScopeEditorPart>;

/**
 * Nested tri-state scope picker for the event-feed widgets (incidents,
 * maintenance), contributed as the `statuspage.event-feed-scope` editor part.
 * The stored config is `{ systemIds, groupIds, excludedSystemIds,
 * systemLabels }`; the resolved scope is `(systemIds ∪ members(groupIds)) −
 * excludedSystemIds`, computed on the backend at read time. A group toggles
 * all its members; a member added to the group later is included
 * automatically (nothing to re-save). Individual members can be excluded from
 * a selected group, or added standalone without their group.
 */
export const EventFeedScopeEditor: React.FC<
  StatusWidgetEditorPartProps<ScopeValue>
> = ({ value, onChange, scope, errors, idPrefix }) => {
  const { systems, groups } = scope;
  const systemName = new Map(systems.map((s) => [s.id, s.name]));
  const [openGroups, setOpenGroups] = useState<Set<string>>(new Set());
  const groupIdSet = new Set(value.groupIds);
  const excludedSet = new Set(value.excludedSystemIds);

  const groupedSystemIds = new Set(groups.flatMap((g) => g.systemIds));
  const ungrouped = systems.filter((s) => !groupedSystemIds.has(s.id));
  // Systems currently in scope: the only ones for which a public label matters.
  const includedSystems = systems.filter((s) =>
    isSystemInScope({ value, groups, systemId: s.id }),
  );
  const scopeErrors = Object.entries(errors).filter(([path]) =>
    ["systemIds", "groupIds", "excludedSystemIds", "systemLabels"].some(
      (key) => path === key || path.startsWith(`${key}.`),
    ),
  );
  const labelId = `${idPrefix}-scope-label`;

  const Row: React.FC<{ id: string; name: string; indent?: boolean }> = ({
    id,
    name,
    indent,
  }) => (
    <Label
      className={cn(
"font-normal leading-normal",
        "flex cursor-pointer items-center gap-2 py-1 text-sm",
        indent && "pl-6",
      )}
    >
      <Checkbox
        checked={isSystemInScope({ value, groups, systemId: id })}
        onCheckedChange={(on) =>
          onChange(toggleScopeSystem({ value, groups, systemId: id, on }))
        }
      />
      <span className="min-w-0 truncate">{name}</span>
    </Label>
  );

  return (
    <div className="space-y-2">
      <div>
        <Label id={labelId}>Systems and groups</Label>
        <p className="mt-0.5 text-xs text-muted-foreground">
          Choose what this block reports on. With nothing selected, it shows
          nothing. A selected group includes members added later. Untick a
          member to leave it out.
        </p>
      </div>
      <div
        role="group"
        aria-labelledby={labelId}
        className="space-y-2 rounded-md border border-border bg-card p-2"
      >
        {groups.length === 0 && systems.length === 0 && (
          <p className="text-xs text-muted-foreground">
            No systems or groups available.
          </p>
        )}
        {groups.map((group) => {
          const open = openGroups.has(group.id);
          const on = groupIdSet.has(group.id);
          const excludedCount = group.systemIds.filter((id) =>
            excludedSet.has(id),
          ).length;
          const members = group.systemIds.filter((id) => systemName.has(id));
          return (
            <div key={group.id}>
              <div className="flex items-center gap-2 py-1 text-sm">
                <button
                  type="button"
                  onClick={() =>
                    setOpenGroups((prev) => {
                      const next = new Set(prev);
                      if (next.has(group.id)) next.delete(group.id);
                      else next.add(group.id);
                      return next;
                    })
                  }
                  aria-label={open ? "Collapse group" : "Expand group"}
                  aria-expanded={open}
                  className="text-muted-foreground hover:text-foreground"
                >
                  {open ? (
                    <ChevronDown className="h-4 w-4" />
                  ) : (
                    <ChevronRight className="h-4 w-4" />
                  )}
                </button>
                <Label className="font-normal leading-normal flex flex-1 cursor-pointer items-center gap-2">
                  <Checkbox
                    checked={on}
                    onCheckedChange={(next) =>
                      onChange(toggleScopeGroup({ value, group, on: next }))
                    }
                  />
                  <span className="min-w-0 truncate font-medium">
                    {group.name}
                  </span>
                </Label>
                {on && excludedCount > 0 && (
                  <Badge variant="secondary" className="text-[10px]">
                    {excludedCount} excluded
                  </Badge>
                )}
              </div>
              {open && (
                <div className="border-l border-border/60 pl-2">
                  {members.length === 0 ? (
                    <p className="py-1 pl-6 text-xs text-muted-foreground">
                      No systems in this group.
                    </p>
                  ) : (
                    members.map((id) => (
                      <Row
                        key={id}
                        id={id}
                        name={systemName.get(id) ?? "Unknown system"}
                        indent
                      />
                    ))
                  )}
                </div>
              )}
            </div>
          );
        })}
        {ungrouped.length > 0 && (
          <div className="border-t border-border/60 pt-1">
            {ungrouped.map((s) => (
              <Row key={s.id} id={s.id} name={s.name} />
            ))}
          </div>
        )}
      </div>
      {includedSystems.length > 0 && (
        <div className="space-y-1 rounded-md border border-border bg-card p-2">
          <p className="text-xs font-medium text-muted-foreground">
            Public labels (optional)
          </p>
          <p className="text-[11px] text-muted-foreground">
            Shown publicly instead of the system name, also on the detail
            page. Leave empty to use the system&apos;s own name.
          </p>
          {includedSystems.map((s) => (
            <div key={s.id} className="flex items-center gap-2">
              <Label
                htmlFor={`${idPrefix}-label-${s.id}`}
                className="font-normal leading-normal w-1/3 min-w-0 truncate text-xs text-muted-foreground"
              >
                {s.name}
              </Label>
              <Input controlSize="sm"
                id={`${idPrefix}-label-${s.id}`}
                value={value.systemLabels[s.id] ?? ""}
                onChange={(e) =>
                  onChange(
                    setScopeLabel({ value, systemId: s.id, label: e.target.value }),
                  )
                }
                placeholder={s.name}
                className="flex-1 text-xs"
              />
            </div>
          ))}
        </div>
      )}
      {scopeErrors.map(([path, message]) => (
        <FormError key={path} className="text-xs">
          {message}
        </FormError>
      ))}
    </div>
  );
};
