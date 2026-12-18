import React from "react";
import { useNavigate } from "react-router";
import { useSettingsPage } from "@checkstack/frontend-api";
import { PageLayout } from "./PageLayout";
import { TabPanel, Tabs } from "./Tabs";
import { cn } from "../utils";

export interface SettingsPageLayoutProps {
  /**
   * Page title. Inside the settings shell the descriptor's label wins, so a
   * page and its nav entry can never disagree; this is the fallback. On a
   * sub-route of the page (`/settings/plugins/install`) this title wins.
   */
  title?: string;
  /**
   * One-line description (descriptor description wins inside the shell,
   * except on a sub-route).
   */
  description?: string;
  /** The page's ONE filled primary action (plus secondary outline buttons). */
  actions?: React.ReactNode;
  /**
   * The page's "Create x" call to action (structural, see `PageLayout`). It
   * renders in the header after `actions`, and is hidden while an `EmptyState`
   * with `ownsCreateAction` is mounted anywhere below, so the create control
   * is offered ONCE. It returns as soon as the list has a row.
   */
  createAction?: React.ReactNode;
  loading?: boolean;
  allowed?: boolean;
  children: React.ReactNode;
}

/**
 * Page chrome for a settings page (Porcelain): title and description from the
 * page's settings descriptor, the page's primary action, and - on a tabs page
 * with more than one visible section - the section tabs (each a deep link
 * `/settings/<page>/<section>`). Use it instead of `PageLayout` on every page
 * under `/settings`.
 */
export function SettingsPageLayout({
  title,
  description,
  actions,
  createAction,
  loading,
  allowed,
  children,
}: SettingsPageLayoutProps): React.ReactElement {
  const view = useSettingsPage();
  const navigate = useNavigate();
  const activeSectionId =
    view?.activeSectionId ?? view?.sections[0]?.id ?? "";
  // A sub-route (e.g. the install wizard under Plugins, the role editor under
  // Teams and access) is its own page: its title and description win, so it
  // does not read as its parent, and the parent's section tabs do not render
  // (they would keep highlighting a section the page is not in).
  const subRoute = view?.subRoute === true;
  const showTabs =
    view !== undefined &&
    view.layout === "tabs" &&
    view.sections.length > 1 &&
    !subRoute;
  const pageTitle = subRoute
    ? (title ?? view.title)
    : (view?.title ?? title ?? "Settings");
  const subtitle = subRoute ? description : (view?.description ?? description);
  return (
    <PageLayout
      title={pageTitle}
      subtitle={subtitle}
      actions={actions}
      createAction={createAction}
      loading={loading}
      allowed={allowed}
      maxWidth="full"
    >
      {showTabs && (
        <Tabs
          items={view.sections.map((section) => ({
            id: section.id,
            label: section.label,
          }))}
          activeTab={activeSectionId}
          onTabChange={(id) => {
            const target = view.sections.find((section) => section.id === id);
            if (target) navigate(target.href);
          }}
        />
      )}
      {showTabs ? (
        // The tabs' aria-controls point at this panel; only the active
        // section is rendered, so it is the one panel.
        <TabPanel id={activeSectionId} activeTab={activeSectionId}>
          {children}
        </TabPanel>
      ) : (
        children
      )}
    </PageLayout>
  );
}

export interface SettingsSectionProps {
  /** Section id; the card is the scroll target of `/settings/<page>/<id>`. */
  id: string;
  title?: string;
  description?: React.ReactNode;
  /** Section-level actions (outline buttons; the page owns the filled one). */
  actions?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}

/**
 * One section of a settings page: an opaque bordered card (6px radius) with a
 * sentence-case heading. Its DOM id `section-<id>` is the scroll target of a
 * section deep link on a stacked page.
 */
export function SettingsSection({
  id,
  title,
  description,
  actions,
  className,
  children,
}: SettingsSectionProps): React.ReactElement {
  const headingId = `section-${id}-title`;
  return (
    <section
      id={`section-${id}`}
      aria-labelledby={title ? headingId : undefined}
      className={cn(
        "scroll-mt-4 rounded-md border border-border bg-card",
        className,
      )}
    >
      {(title || actions) && (
        <header className="flex flex-wrap items-start justify-between gap-3 border-b border-border px-4 py-3">
          {/* basis-64 + flex-1: the title block's flex basis is a fixed 16rem,
              not its max-content width, so the actions share the title's row
              whenever 16rem + actions fit, and the long description wraps
              instead of pushing them down. The wrap point depends only on the
              container width - never on the description length or on what
              the actions currently show. */}
          <div className="min-w-0 flex-1 basis-64 space-y-0.5">
            {title && (
              <h2 id={headingId} className="text-base font-bold text-foreground">
                {title}
              </h2>
            )}
            {description && (
              <p className="text-sm text-muted-foreground">{description}</p>
            )}
          </div>
          {actions && (
            <div className="flex shrink-0 flex-wrap items-center gap-2">
              {actions}
            </div>
          )}
        </header>
      )}
      <div className="p-4">{children}</div>
    </section>
  );
}
