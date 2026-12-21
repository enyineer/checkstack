import React from "react";
import { Link } from "react-router";
import {
  resolveSettingsPath,
  type ResolvedSettingsPage,
} from "@checkstack/common";
import { useText } from "@checkstack/frontend-api";
import {
  DynamicIcon,
  cn,
  focusRing,
} from "@checkstack/ui";
import { groupSettingsPages } from "../settings-route.logic";

/** The tooltip of a group heading: who the settings in it are for. */
function audienceHint({ audience }: { audience: string }): string {
  return `Settings for ${audience}`;
}

/**
 * The settings section nav: Personal ("you"), Organization ("managers"),
 * Platform ("admins"), each listing the pages the caller may see. Rendered
 * inside the settings sidebar (docked column and mobile drawer).
 */
export function SettingsNav({
  pages,
  activePageId,
  onNavigate,
}: {
  pages: readonly ResolvedSettingsPage[];
  activePageId: string | undefined;
  /** Called after a page link was clicked (closes the mobile drawer). */
  onNavigate?: () => void;
}): React.ReactElement {
  const t = useText();
  const groups = groupSettingsPages({ pages });
  return (
    <>
      <nav
        aria-label="Settings sections"
        // Inside the sidebar column, which carries `data-nav-column`.
        data-nav-ok="inside the settings sidebar column"
        className="space-y-4"
      >
        {groups.map(({ group, meta, pages: groupPages }) => (
          <div key={group} className="space-y-1">
            <h2
              className="px-2 text-xs font-bold text-muted-foreground"
              title={audienceHint({ audience: meta.audience })}
            >
              {t(meta.label)}
            </h2>
            <ul>
              {groupPages.map((page) => {
                const current = page.id === activePageId;
                return (
                  <li key={page.id}>
                    <Link
                      to={resolveSettingsPath({ page })}
                      data-tour={`nav:settings:${page.id}`}
                      onClick={onNavigate}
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
