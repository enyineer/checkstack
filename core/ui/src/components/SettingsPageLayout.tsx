import React from "react";
import { useNavigate } from "react-router";
import { useSettingsPage } from "@checkstack/frontend-api";
import { PageLayout, type PageAccess } from "./PageLayout";
import { TabPanel, Tabs } from "./Tabs";
import { cn } from "../utils";
import { createRegisteredContext } from "../utils/registered-context";

interface SettingsPageLayoutBaseProps {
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
  /** Further buttons, after the main one (see `PageLayout`). */
  actions?: React.ReactNode;
  /**
   * The page's "New x" button (see `PageLayout`). A tab reports its own with
   * `usePageCreateAction`.
   */
  createAction?: React.ReactNode;
  /** The "..." menu (see `PageLayout`). */
  moreActions?: React.ReactNode;
  /**
   * How wide the page is. `form` (default): one readable column for fields and
   * short lists. `table`: the whole width, for a page that is mainly a table.
   * These are the only two widths under `/settings`.
   */
  width?: SettingsPageWidth;
  children: React.ReactNode;
}

export type SettingsPageWidth = "form" | "table";

export type SettingsPageLayoutProps = SettingsPageLayoutBaseProps & PageAccess;

const WIDTH = { form: "4xl", table: "full" } as const satisfies Record<
  SettingsPageWidth,
  string
>;

/**
 * How many sections are on the page now, and whether the page header already
 * says what a lone section would repeat.
 */
interface SectionCensus {
  join: () => () => void;
  alone: boolean;
  /** The page shows its own description and no tabs. */
  described: boolean;
}

const SectionCensusContext = createRegisteredContext<SectionCensus | undefined>(
  "ui.SettingsSectionCensus",
);

function useSectionCensus({ described }: { described: boolean }): SectionCensus {
  const [count, setCount] = React.useState(0);
  const join = React.useCallback(() => {
    setCount((current) => current + 1);
    return () => setCount((current) => current - 1);
  }, []);
  const alone = count === 1;
  return React.useMemo(() => ({ join, alone, described }), [join, alone, described]);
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
  moreActions,
  width = "form",
  children,
  ...access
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
  const census = useSectionCensus({
    described: subtitle !== undefined && !showTabs,
  });
  return (
    <PageLayout
      title={pageTitle}
      subtitle={subtitle}
      actions={actions}
      createAction={createAction}
      moreActions={moreActions}
      maxWidth={WIDTH[width]}
      loadingKind={width}
      {...access}
    >
      <SectionCensusContext.Provider value={census}>
        {showTabs && (
          <Tabs
            items={view.sections.map((section) => ({
              id: section.id,
              label: section.label,
            }))}
            value={activeSectionId}
            onValueChange={(id) => {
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
      </SectionCensusContext.Provider>
    </PageLayout>
  );
}

export interface SettingsSectionProps {
  /** Section id; the card is the scroll target of `/settings/<page>/<id>`. */
  id: string;
  title?: string;
  /**
   * Show the title also when the section is alone: it says something the page
   * title and the tab do not, or another block stands beside the section.
   */
  keepTitle?: boolean;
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
 *
 * A section that is ALONE on its page draws no heading: the page title (or the
 * tab) right above it already says the same. The heading stays for assistive
 * technology, and the actions stay visible. Never put a `Card` in here: the
 * section is the card.
 */
export function SettingsSection({
  id,
  title,
  keepTitle = false,
  description,
  actions,
  className,
  children,
}: SettingsSectionProps): React.ReactElement {
  const headingId = `section-${id}-title`;
  const census = React.useContext(SectionCensusContext);
  const join = census?.join;
  // Layout effect: the heading is gone before the first paint.
  React.useLayoutEffect(() => join?.(), [join]);
  const alone = census?.alone === true;
  // Plain text repeats the page's own sentence; anything richer (a link, a
  // warning) is content and stays.
  const showDescription =
    Boolean(description) &&
    !(alone && census.described && typeof description === "string");
  const showTitle = Boolean(title) && (keepTitle || !alone);
  return (
    <section
      id={`section-${id}`}
      aria-labelledby={title ? headingId : undefined}
      className={cn(
        "scroll-mt-4 rounded-md border border-border bg-card",
        className,
      )}
    >
      {title && !showTitle && (
        <h2 id={headingId} className="sr-only">
          {title}
        </h2>
      )}
      {(showTitle || showDescription || actions) && (
        <header className="flex flex-wrap items-start justify-between gap-3 border-b border-border px-4 py-3">
          {/* basis-64 + flex-1: the title block's flex basis is a fixed 16rem,
              not its max-content width, so the actions share the title's row
              whenever 16rem + actions fit, and the long description wraps
              instead of pushing them down. The wrap point depends only on the
              container width - never on the description length or on what
              the actions currently show. */}
          <div className="min-w-0 flex-1 basis-64 space-y-0.5 empty:hidden">
            {showTitle && (
              <h2 id={headingId} className="text-base font-bold text-foreground">
                {title}
              </h2>
            )}
            {showDescription && (
              <p className="text-sm text-muted-foreground">{description}</p>
            )}
          </div>
          {actions && (
            <div className="flex max-w-full shrink-0 flex-wrap items-center gap-2">
              {actions}
            </div>
          )}
        </header>
      )}
      <div className="p-4">{children}</div>
    </section>
  );
}
