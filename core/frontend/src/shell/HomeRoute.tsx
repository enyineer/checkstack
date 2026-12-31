import React, { useCallback, useEffect, useMemo, useState } from "react";
import { SlidersHorizontal } from "lucide-react";
import {
  DashboardSlot,
  ExtensionComponent,
  ExtensionSlot,
  HomeSectionSlot,
  HomeTopSlot,
  accessApiRef,
  pluginRegistry,
  useApi,
  useHomeAttention,
  useHomeLayout,
  useHomeTopSettled,
  useKioskMode,
  useSlotExtensions,
  type HomeSectionContext,
  type HomeSectionMetadata,
} from "@checkstack/frontend-api";
import {
  Checkbox,
  PageLayout,
  Popover,
  PopoverContent,
  PopoverTrigger,
  SectionCardAction,
  SectionFooterRow,
  Skeleton,
  Label,
  cn,
} from "@checkstack/ui";
import {
  homeBands,
  homeHeaderOwner,
  homeHeaderSection,
  homeSections,
  isSectionCollapsed,
  toggleHiddenSection,
  type HomeSectionEntry,
} from "./home-sections.logic";

/** How long the lower band waits for the top band's data before showing anyway. */
export const TOP_SETTLE_TIMEOUT_MS = 3000;

/**
 * The ONE vertical rhythm between Home's sections (top band, lower band and
 * the footer row), so no section is followed by a larger gap than another.
 */
export const HOME_SECTION_GAP = "space-y-4";

/** Home's title when no section renders one (see `pageTitle`). */
const HOME_TITLE = "Home";

/**
 * Home's loading frame when the section that renders the header supplies none
 * (and before the caller's access is known): the real "Home" title and a body
 * frame, never a different-looking page skeleton that is then replaced.
 */
const HomeLoadingFrame: React.FC = () => (
  <PageLayout title={HOME_TITLE} maxWidth="5xl">
    <Skeleton className="h-24 w-full" />
  </PageLayout>
);

/** One extension as the route holds it (the slot's own type, narrowed). */
type SectionExtension = ReturnType<
  typeof useSlotExtensions<typeof HomeSectionSlot>
>[number];

/**
 * Mounts one section with its context. The context is memoized on
 * `collapsed` (and the stable `setCollapsed`), so the slot's shallow-context bail-out
 * keeps an unchanged section from re-rendering with every shell render.
 */
const HomeSectionHost: React.FC<{
  extension: SectionExtension;
  entry: HomeSectionEntry;
  collapsed: boolean;
  onSetCollapsed: (args: { id: string; collapsed: boolean }) => void;
  /** Shown in the section's place while its chunk loads. */
  fallback?: React.ReactNode;
}> = ({ extension, entry, collapsed, onSetCollapsed, fallback }) => {
  const { id } = entry;
  const setCollapsed = useCallback(
    (next: boolean) => onSetCollapsed({ id, collapsed: next }),
    [onSetCollapsed, id],
  );
  const context = useMemo<HomeSectionContext>(
    () => ({ collapsed, setCollapsed }),
    [collapsed, setCollapsed],
  );
  // A plain block wrapper: a section that fills its parent's height
  // (e.g. a full-height PageLayout) sizes to its content here instead
  // of stretching against the stack and pushing the next section away.
  return (
    <div data-home-section={id} data-home-band={entry.band}>
      <ExtensionComponent
        extension={extension}
        context={context}
        fallback={fallback}
      />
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
      <SectionCardAction icon={<SlidersHorizontal aria-hidden />}>
        Customize home
      </SectionCardAction>
    </PopoverTrigger>
    <PopoverContent align="end" className="w-64 bg-card p-3">
      <p className="mb-2 text-xs text-muted-foreground">
        Show or hide sections below your problems. Your problems always show.
      </p>
      <ul className="space-y-1.5" aria-label="Home sections">
        {customizable.map((section) => {
          const shown = !hiddenSections.includes(section.id);
          const inputId = `home-customize-${section.id}`;
          return (
            <li key={section.id}>
              <Label
                htmlFor={inputId}
                className="font-normal leading-normal flex cursor-pointer items-center gap-2 text-sm"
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
              </Label>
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
 * follows: while Home is red (see `useHomeAttention`) its sections start
 * `collapsed: true` (one header line each); the user folds or unfolds any of
 * them with the section's header toggle and the choice sticks this visit,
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
  settleTimeoutMs = TOP_SETTLE_TIMEOUT_MS,
}: {
  pluginsInitializing: boolean;
  /** How long the lower band waits for the top band's data (tests shorten it). */
  settleTimeoutMs?: number;
}): React.ReactElement {
  const sectionExtensions = useSlotExtensions(HomeSectionSlot);
  const { principal, loading: accessLoading } =
    useApi(accessApiRef).useGatePrincipal();
  const attention = useHomeAttention();
  const layout = useHomeLayout();
  // A wall screen uses its whole width and offers nothing to click.
  const kiosk = useKioskMode().active;
  // The user's fold/unfold choices this visit, keyed by section id. Never
  // derived from data: a refetch, a new attention state or a filter change
  // must not undo what the user did (see `isSectionCollapsed`).
  const [choices, setChoices] = useState<Readonly<Record<string, boolean>>>({});
  const onSetCollapsed = useCallback(
    ({ id, collapsed }: { id: string; collapsed: boolean }) => {
      setChoices((previous) => ({ ...previous, [id]: collapsed }));
    },
    [],
  );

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
          fallback: extension.metadata.fallback,
        })),
        principal,
      }),
    [sectionExtensions, principal],
  );
  const bands = useMemo(
    () => homeBands({ sections, hiddenSections: layout.hiddenSections }),
    [sections, layout.hiddenSections],
  );

  // The top band's code-split sections: Home's header and verdict live in
  // them. The lower band (below them) mounts only once their chunks are in, so
  // an eager lower section ("Get started") can never render first and then be
  // pushed down when the header section arrives.
  const topLoaders = useMemo(
    () =>
      bands.top.flatMap((entry) => {
        const load = sectionExtensions.find(
          (candidate) => candidate.id === entry.extensionId,
        )?.load;
        return load ? [load] : [];
      }),
    [bands.top, sectionExtensions],
  );
  const [settledLoaders, setSettledLoaders] = useState<typeof topLoaders>();
  useEffect(() => {
    let cancelled = false;
    // The same module promise React.lazy awaits (dynamic imports are cached),
    // so this costs no second download. A failed chunk counts as settled: the
    // section's own error boundary reports it, the rest of Home still shows.
    void Promise.allSettled(topLoaders.map((load) => load())).then(() => {
      if (!cancelled) setSettledLoaders(topLoaders);
    });
    return () => {
      cancelled = true;
    };
  }, [topLoaders]);
  const topBandLoaded =
    topLoaders.length === 0 || settledLoaders === topLoaders;

  // The top band's DATA decides its height (the queue is shorter or taller than
  // its loading frame), so the lower band also waits for the top band to report
  // `settled` (error and denial count). A top band that never reports (a chunk
  // that failed to load, a third-party section) must not hide the lower band
  // forever: after TOP_SETTLE_TIMEOUT_MS it shows anyway.
  const topReportedSettled = useHomeTopSettled();
  const [settleTimedOut, setSettleTimedOut] = useState(false);
  useEffect(() => {
    if (!topBandLoaded || topLoaders.length === 0) return;
    const timer = setTimeout(
      () => setSettleTimedOut(true),
      settleTimeoutMs,
    );
    return () => clearTimeout(timer);
  }, [topBandLoaded, topLoaders.length, settleTimeoutMs]);
  const settledNow =
    topBandLoaded &&
    (topLoaders.length === 0 || topReportedSettled || settleTimedOut);
  // Settled ONCE is settled for this visit: a scope switch or a failed refresh
  // puts the top band back to "loading", and unmounting the lower band for it
  // would throw away what was opened there and send all its reads again.
  const [wasSettled, setWasSettled] = useState(false);
  if (settledNow && !wasSettled) setWasSettled(true);
  const topBandSettled = settledNow || wasSettled;

  // Which sections are allowed is unknown until the caller's facts arrive:
  // show the loading frame of the section that will render the header (the
  // lowest-order title section, however it is gated), so the page the access
  // check resolves into has the same header and frames.
  if (accessLoading) {
    const owner = homeHeaderSection({
      sections: pluginRegistry
        .getExtensions(HomeSectionSlot.id)
        .map((extension) => {
          const metadata = extension.metadata as
            | HomeSectionMetadata
            | undefined;
          return {
            pageTitle: metadata?.pageTitle === true,
            order: metadata?.order ?? 0,
            fallback: metadata?.fallback,
          };
        })
        .toSorted((a, b) => a.order - b.order),
    });
    const Frame = owner?.fallback ?? HomeLoadingFrame;
    return <Frame />;
  }
  if (sections.length === 0) {
    if (pluginsInitializing) return <HomeLoadingFrame />;
    return (
      <PageLayout title={HOME_TITLE}>
        <ExtensionSlot slot={HomeTopSlot} />
        <ExtensionSlot slot={DashboardSlot} />
      </PageLayout>
    );
  }

  const headerSection = homeHeaderSection({ sections: bands.top });
  const frameFor = (entry: HomeSectionEntry): React.ReactNode => {
    if (entry !== headerSection) return undefined;
    const Frame = entry.fallback ?? HomeLoadingFrame;
    return <Frame />;
  };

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
            choices,
            id: entry.id,
          })}
          onSetCollapsed={onSetCollapsed}
          fallback={frameFor(entry)}
        />
      ) : null;
    });

  const setHidden = layout.setHiddenSections;
  const lowerBand = topBandSettled &&
    (bands.lower.length > 0 || (!kiosk && bands.customizable.length > 0)) && (
    <div
      className={cn(!kiosk && "max-w-5xl", HOME_SECTION_GAP)}
      data-home-lower-band
    >
      {renderBand(bands.lower)}
      {!kiosk && setHidden && bands.customizable.length > 0 && (
        <SectionFooterRow>
          <CustomizeHomeMenu
            customizable={bands.customizable}
            hiddenSections={layout.hiddenSections}
            onChange={setHidden}
          />
        </SectionFooterRow>
      )}
    </div>
  );

  const stack = renderBand(bands.top);

  if (homeHeaderOwner({ sections }) === "section") {
    return (
      <div className={HOME_SECTION_GAP}>
        {/* The header section's PageLayout is `flushBottom`: it leaves the gap
            to this stack, so no two blocks can ever overlap. */}
        {stack}
        {lowerBand}
      </div>
    );
  }
  return (
    <PageLayout title={HOME_TITLE} maxWidth="5xl">
      <ExtensionSlot slot={HomeTopSlot} />
      <div className={HOME_SECTION_GAP}>
        {stack}
        {lowerBand}
      </div>
    </PageLayout>
  );
}
