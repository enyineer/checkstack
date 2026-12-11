import React from "react";
import { Link, useNavigate } from "react-router";
import {
  resolveSettingsPath,
  type ResolvedSettingsPage,
} from "@checkstack/common";
import { useText } from "@checkstack/frontend-api";
import {
  DynamicIcon,
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
  cn,
  focusRing,
} from "@checkstack/ui";
import { groupSettingsPages } from "../settings-route.logic";

/**
 * The settings section nav: Personal ("you"), Organization ("managers"),
 * Platform ("admins"), each listing the pages the caller may see. On small
 * screens it collapses into a select at the top.
 */
export function SettingsNav({
  pages,
  activePageId,
}: {
  pages: readonly ResolvedSettingsPage[];
  activePageId: string | undefined;
}): React.ReactElement {
  const navigate = useNavigate();
  const t = useText();
  const groups = groupSettingsPages({ pages });
  return (
    <>
      <div className="md:hidden">
        <Select
          value={activePageId}
          onValueChange={(pageId) => navigate(resolveSettingsPath({ page: { id: pageId } }))}
        >
          <SelectTrigger aria-label="Settings page">
            <SelectValue placeholder="Choose a settings page" />
          </SelectTrigger>
          <SelectContent>
            {groups.map(({ group, meta, pages: groupPages }) => (
              <SelectGroup key={group}>
                <SelectLabel>
                  {meta.label} · {meta.audience}
                </SelectLabel>
                {groupPages.map((page) => (
                  <SelectItem key={page.id} value={page.id}>
                    {t(page.label)}
                  </SelectItem>
                ))}
              </SelectGroup>
            ))}
          </SelectContent>
        </Select>
      </div>
      <nav aria-label="Settings sections" className="hidden space-y-4 md:block">
        {groups.map(({ group, meta, pages: groupPages }) => (
          <div key={group} className="space-y-1">
            <h2 className="flex items-baseline justify-between px-2 text-xs font-bold text-muted-foreground">
              <span>{meta.label}</span>
              <span className="font-normal">{meta.audience}</span>
            </h2>
            <ul>
              {groupPages.map((page) => {
                const current = page.id === activePageId;
                return (
                  <li key={page.id}>
                    <Link
                      to={resolveSettingsPath({ page })}
                      data-tour={`nav:settings:${page.id}`}
                      aria-current={current ? "page" : undefined}
                      className={cn(
                        "flex h-[30px] items-center gap-2 rounded px-2 text-sm",
                        current
                          ? "bg-inset font-bold text-link"
                          : "text-foreground hover:bg-hover",
                        focusRing,
                      )}
                    >
                      <DynamicIcon
                        name={page.icon}
                        className="h-4 w-4 shrink-0 text-muted-foreground"
                      />
                      <span className="truncate">{t(page.label)}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>
    </>
  );
}
