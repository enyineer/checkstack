import React from "react";
import { Link } from "react-router";
import {
  navAnchor,
  resolveSettingsPath,
  type ResolvedSettingsPage,
} from "@checkstack/common";
import { useText } from "@checkstack/frontend-api";
import {
  DynamicIcon,
  cn,
  focusRing,
} from "@checkstack/ui";
import {
  groupSettingsPages,
  type SettingsRouteLink,
} from "../settings-route.logic";

const NAV_LINK_CLASS = "flex h-[30px] items-center gap-2 rounded px-2 text-sm";

/**
 * The settings section nav: Personal ("you"), Organization ("managers"),
 * Platform ("admins"), each listing the pages the caller may see, then the
 * plugin pages placed under that section by route (`links`, e.g. a
 * runtime-installed plugin's page under Settings > Platform). On small
 * screens it is hidden: the settings search box lists the pages when focused,
 * so one control picks the page (UX critic M14).
 */
export function SettingsNav({
  pages,
  links = [],
  activePageId,
}: {
  pages: readonly ResolvedSettingsPage[];
  links?: readonly SettingsRouteLink[];
  activePageId: string | undefined;
}): React.ReactElement {
  const t = useText();
  const groups = groupSettingsPages({ pages, links });
  return (
    <>
      <nav aria-label="Settings sections" className="hidden space-y-4 md:block">
        {groups.map(({ group, meta, pages: groupPages, links: groupLinks }) => (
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
              {groupLinks.map((link) => (
                <li key={link.id}>
                  <Link
                    to={link.path}
                    data-tour={navAnchor({ id: link.id })}
                    className={cn(
                      NAV_LINK_CLASS,
                      "text-foreground hover:bg-hover",
                      focusRing,
                    )}
                  >
                    <DynamicIcon
                      name={link.icon}
                      className="h-4 w-4 shrink-0 text-muted-foreground"
                    />
                    <span className="truncate">{t(link.label)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </nav>
    </>
  );
}
