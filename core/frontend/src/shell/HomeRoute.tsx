import React, { useCallback, useMemo, useState } from "react";
import { SlidersHorizontal } from "lucide-react";
import {
  DashboardSlot,
  ExtensionComponent,
  ExtensionSlot,
  HomeSectionSlot,
  HomeTopSlot,
  accessApiRef,
  useApi,
  useHomeAttention,
  useHomeLayout,
  useSlotExtensions,
  type HomeSectionContext,
} from "@checkstack/frontend-api";
import {
  Button,
  Checkbox,
  PageLayout,
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@checkstack/ui";
import { PageSkeleton } from "../components/AppSkeletons";
import {
  homeBands,
  homeHeaderOwner,
  homeSections,
  isSectionCollapsed,
  toggleHiddenSection,
  type HomeSectionEntry,
} from "./home-sections.logic";

/** Home's title when no section renders one (see `pageTitle`). */
const HOME_TITLE = "Home";

/** One extension as the route holds it (the slot's own type, narrowed). */
type SectionExtension = ReturnType<
  typeof useSlotExtensions<typeof HomeSectionSlot>
>[number];

/**
 * Mounts one section with its context. The context is memoised on
 * `collapsed` (and the stable `expand`), so the slot's shallow-context bail-out
 * keeps an unchanged section from re-rendering with every shell render.
 */
const HomeSectionHost: React.FC<{
  extension: SectionExtension;
  entry: HomeSectionEntry;
  collapsed: boolean;
  onExpand: (id: string) => void;
}> = ({ extension, entry, collapsed, onExpand }) => {
  const { id } = entry;
  const expand = useCallback(() => onExpand(id), [onExpand, id]);
  const context = useMemo<HomeSectionContext>(
    () => ({ collapsed, expand }),
    [collapsed, expand],
  );
  // A plain block wrapper: a section that fills its parent's height
  // (e.g. a full-height PageLayout) sizes to its content here instead
  // of stretching against the stack and pushing the next section away.
  return (
    <div data-home-section={id} data-home-band={entry.band}>
      <ExtensionComponent extension={extension} context={context} />
    </div>
  );
};

/**
 * The "Customize home" menu at the end of the page: one toggle per hideable
 * lower-band section. The top band is never listed (it can never be hidden).
 * Shown only to a caller who can save the choice (a signed-in user).
 */
const CustomizeHomeMenu: React.FC<{
  customizable: readonly HomeSectionEntry[];
  hiddenSections: readonly string[];
  onChange: (ids: readonly string[]) => void;
}> = ({ customizable, hiddenSections, onChange }) => (
  <Popover>
    <PopoverTrigger asChild>
      <Button variant="ghost" size="sm" className="text-muted-foreground">
        <SlidersHorizontal aria-hidden className="size-3.5" />
        Customize home
      </Button>
    </PopoverTrigger>
    <PopoverContent align="start" className="w-64 bg-card p-3">
      <p className="mb-2 text-xs text-muted-foreground">
        Show or hide sections below your problems. Your problems always show.
      </p>
      <ul className="space-y-1.5" aria-label="Home sections">
        {customizable.map((section) => {
          const shown = !hiddenSections.includes(section.id);
          const inputId = `home-customize-${section.id}`;
          return (
            <li key={section.id}>
              <label
                htmlFor={inputId}
                className="flex cursor-pointer items-center gap-2 text-sm"
              >
                <Checkbox
                  id={inputId}
                  checked={shown}
                  onCheckedChange={() =>
                    onChange(
                      toggleHiddenSection({
                        hiddenSections,
                        id: section.id,
                        customizable,
                      }),
                    )
                  }
                />
                {section.title}
              </label>
            </li>
          );
        })}
      </ul>
    </PopoverContent>
  </Popover>
);

/**
 * The home route (`/`): the page title, the {@link HomeTopSlot} cards under
 * it, then every {@link HomeSectionSlot} section the visitor may see in two
 * bands. The TOP band (triage's verdict, "Needs attention", ...) is stacked
 * by `order` and never collapses or hides. The LOWER band (`band: "lower"`)
 * follows: while Home is red (see `useHomeAttention`) its sections get
 * `collapsed: true` (one line each) until the user expands them this visit,
 * sections the user hid in Home preferences are not rendered, and a small
 * "Customize home" menu at the end toggles them. With no section at all the
 * {@link DashboardSlot} sections render stacked.
 *
 * The title comes first on every page, so the cards never sit above it: a
 * section that declares `pageTitle` (triage's queue, or the open problems for
 * a caller the queue is hidden from) renders the title AND the top cards under
 * it; otherwise the shell renders a "Home" title with the cards.
 */
export function HomeRoute({
  pluginsInitializing,
}: {
  pluginsInitializing: boolean;
}): React.ReactElement {
  const sectionExtensions = useSlotExtensions(HomeSectionSlot);
  const { principal, loading: accessLoading } =
    useApi(accessApiRef).useGatePrincipal();
  const attention = useHomeAttention();
  const layout = useHomeLayout();
  const [expandedIds, setExpandedIds] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const expand = useCallback((id: string) => {
    setExpandedIds((previous) => new Set(previous).add(id));
  }, []);

  const sections = useMemo(
    () =>
      homeSections({
        sections: sectionExtensions.map((extension) => ({
          extensionId: extension.id,
          id: extension.metadata.id,
          order: extension.metadata.order,
          gate: extension.metadata.gate,
          pageTitle: extension.metadata.pageTitle,
          band: extension.metadata.band,
          title: extension.metadata.title,
          hideable: extension.metadata.hideable,
        })),
        principal,
      }),
    [sectionExtensions, principal],
  );
  const bands = useMemo(
    () => homeBands({ sections, hiddenSections: layout.hiddenSections }),
    [sections, layout.hiddenSections],
  );

  // Which sections are allowed is unknown until the caller's facts arrive,
  // and the sections themselves until the plugins have registered.
  if (accessLoading) return <PageSkeleton />;
  if (sections.length === 0) {
    if (pluginsInitializing) return <PageSkeleton />;
    return (
      <PageLayout title={HOME_TITLE}>
        <ExtensionSlot slot={HomeTopSlot} />
        <ExtensionSlot slot={DashboardSlot} />
      </PageLayout>
    );
  }

  const renderBand = (entries: readonly HomeSectionEntry[]) =>
    entries.map((entry) => {
      const extension = sectionExtensions.find(
        (candidate) => candidate.id === entry.extensionId,
      );
      return extension ? (
        <HomeSectionHost
          key={extension.id}
          extension={extension}
          entry={entry}
          collapsed={isSectionCollapsed({
            band: entry.band,
            attention,
            expandedIds,
            id: entry.id,
          })}
          onExpand={expand}
        />
      ) : null;
    });

  const setHidden = layout.setHiddenSections;
  const lowerBand = (bands.lower.length > 0 || bands.customizable.length > 0) && (
    <div className="max-w-5xl space-y-3" data-home-lower-band>
      {renderBand(bands.lower)}
      {setHidden && bands.customizable.length > 0 && (
        <div className="flex justify-end">
          <CustomizeHomeMenu
            customizable={bands.customizable}
            hiddenSections={layout.hiddenSections}
            onChange={setHidden}
          />
        </div>
      )}
    </div>
  );

  const stack = renderBand(bands.top);

  if (homeHeaderOwner({ sections }) === "section") {
    return (
      <div className="space-y-10">
        {stack}
        {lowerBand}
      </div>
    );
  }
  return (
    <PageLayout title={HOME_TITLE} maxWidth="5xl">
      <ExtensionSlot slot={HomeTopSlot} />
      <div className="space-y-10">
        {stack}
        {lowerBand}
      </div>
    </PageLayout>
  );
}
