import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Link } from "react-router";
import {
  ExtensionComponent,
  useSlotExtensions,
  type SlotExtensionEntry,
} from "@checkstack/frontend-api";
import { resolveRoute, type Gate, type StatusKind } from "@checkstack/common";
import {
  catalogRoutes,
  SystemOverviewCardsSlot,
  type System,
  type SystemOverviewCardContext,
} from "@checkstack/catalog-common";
import { Button, EmptyState, Skeleton, cn } from "@checkstack/ui";
import { useHubReadAccess } from "./hubReadGate";
import { setupShortcuts, setupText } from "./setupMonitoring.logic";
import { overviewPending } from "./overviewPending.logic";
import { fullWidthCards } from "./overviewLayout.logic";

/** A card that says it loads, and never stops, is revealed anyway after this long. */
const CARD_GRACE_MS = 8000;
/**
 * A card that says nothing at all (reporting is optional) and renders nothing is
 * waited for this long, enough for a lazy card's code to arrive. One that
 * rendered something is settled at once.
 */
const SILENT_CARD_MS = 1000;

type CardExtension = SlotExtensionEntry<typeof SystemOverviewCardsSlot>;

/** A card behind its read gate; failing it the card reports settled and hides. */
const GatedCard: React.FC<{
  gate: Gate;
  extension: CardExtension;
  context: SystemOverviewCardContext;
}> = ({ gate, extension, context }) => {
  const { allowed, loading } = useHubReadAccess({ gate, systemId: context.system.id });
  const { onLoadingChange } = context;
  useEffect(() => {
    if (!loading && !allowed) onLoadingChange(extension.id, false);
  }, [loading, allowed, onLoadingChange, extension.id]);
  if (loading || !allowed) return null;
  return <ExtensionComponent extension={extension} context={context} />;
};

/**
 * Whether any child of the container rendered something. Cards that have
 * nothing to show render nothing (their wrapper is `empty`), so a container
 * of only such wrappers is visually blank.
 */
function useHasRenderedCards(ref: React.RefObject<HTMLElement | null>) {
  const [hasContent, setHasContent] = useState(true);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const measure = () =>
      setHasContent(
        [...element.children].some((child) => child.childElementCount > 0),
      );
    measure();
    const observer = new MutationObserver(measure);
    observer.observe(element, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [ref]);
  return hasContent;
}

/** The ids of the cards that rendered something (`data-card` on their wrapper). */
function useRenderedCardIds(
  ref: React.RefObject<HTMLElement | null>,
): ReadonlySet<string> {
  const [ids, setIds] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const measure = () => {
      const next = [...element.children].flatMap((child) =>
        child.childElementCount > 0 && child instanceof HTMLElement && child.dataset.card
          ? [child.dataset.card]
          : [],
      );
      setIds((prev) =>
        prev.size === next.length && next.every((id) => prev.has(id))
          ? prev
          : new Set(next),
      );
    };
    measure();
    const observer = new MutationObserver(measure);
    observer.observe(element, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [ref]);
  return ids;
}

/**
 * Overview: summary cards contributed through `SystemOverviewCardsSlot`
 * (full or half width), revealed together once every card settled so they
 * do not pop in one by one.
 */
export const SystemOverviewTab: React.FC<{
  system: System;
  environmentId: string | null;
  rail: React.ReactNode;
  /** The caller can manage this system (offers the first setup steps). */
  canManageSystem: boolean;
  /** Ids of the tabs the hub shows, to offer only links that exist. */
  availableTabs: ReadonlySet<string>;
  /** The status in the page header; undefined while it is not known. */
  status: StatusKind | undefined;
}> = ({
  system,
  environmentId,
  rail,
  canManageSystem,
  availableTabs,
  status,
}) => {
  const cardsRef = useRef<HTMLDivElement>(null);
  const hasCards = useHasRenderedCards(cardsRef);
  const cards = useSlotExtensions(SystemOverviewCardsSlot);
  const ordered = useMemo(
    () =>
      cards.toSorted(
        (a, b) => (a.metadata?.order ?? 0) - (b.metadata?.order ?? 0),
      ),
    [cards],
  );

  const expected = ordered.length;
  const [reported, setReported] = useState<ReadonlySet<string>>(new Set());
  const [loadingIds, setLoadingIds] = useState<ReadonlySet<string>>(new Set());
  const rendered = useRenderedCardIds(cardsRef);
  const [graceElapsed, setGraceElapsed] = useState(false);
  const [silenceElapsed, setSilenceElapsed] = useState(false);
  useEffect(() => {
    const grace = setTimeout(() => setGraceElapsed(true), CARD_GRACE_MS);
    const silence = setTimeout(() => setSilenceElapsed(true), SILENT_CARD_MS);
    return () => {
      clearTimeout(grace);
      clearTimeout(silence);
    };
  }, [system.id]);

  const onLoadingChange = useCallback((sourceId: string, loading: boolean) => {
    setReported((prev) =>
      prev.has(sourceId) ? prev : new Set(prev).add(sourceId),
    );
    setLoadingIds((prev) => {
      if (loading === prev.has(sourceId)) return prev;
      const next = new Set(prev);
      if (loading) next.add(sourceId);
      else next.delete(sourceId);
      return next;
    });
  }, []);

  const pending = overviewPending({
    cardIds: ordered.map((card) => card.id),
    reported,
    loadingIds,
    rendered,
    silenceElapsed,
    graceElapsed,
  });

  const fullWidth = fullWidthCards({
    cards: ordered.map((card) => ({
      id: card.id,
      width: card.metadata?.width ?? "half",
    })),
    rendered,
  });

  const tabHref = useCallback(
    (tabId: string) =>
      resolveRoute(catalogRoutes.routes.systemTab, {
        systemId: system.id,
        tab: tabId,
      }),
    [system.id],
  );

  return (
    <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
      <div className="min-w-0">
        {pending && (
          <div className="space-y-4" aria-hidden="true">
            <Skeleton variant="card" />
            <Skeleton variant="card" />
          </div>
        )}
        <div
          ref={cardsRef}
          className={pending ? "hidden" : "grid gap-4 md:grid-cols-2"}
        >
          {ordered.map((extension) => {
            const context: SystemOverviewCardContext = {
              system,
              environmentId,
              tabHref: tabHref(extension.metadata?.tabId ?? "overview"),
              onLoadingChange,
            };
            return (
              <div
                key={extension.id}
                data-card={extension.id}
                className={cn(
                  "min-w-0 empty:hidden",
                  fullWidth.has(extension.id) && "md:col-span-2",
                )}
              >
                {extension.metadata?.gate ? (
                  <GatedCard
                    gate={extension.metadata.gate}
                    extension={extension}
                    context={context}
                  />
                ) : (
                  <ExtensionComponent extension={extension} context={context} />
                )}
              </div>
            );
          })}
        </div>
        {!pending && (expected === 0 || !hasCards) && (
          <SetupMonitoringCard
            canManageSystem={canManageSystem}
            availableTabs={availableTabs}
            tabHref={tabHref}
            status={status}
          />
        )}
      </div>
      {rail}
    </div>
  );
};

/** What an Overview with no cards says: nothing is monitored yet, and the first steps. */
const SetupMonitoringCard: React.FC<{
  canManageSystem: boolean;
  availableTabs: ReadonlySet<string>;
  tabHref: (tabId: string) => string;
  status: StatusKind | undefined;
}> = ({ canManageSystem, availableTabs, tabHref, status }) => {
  const shortcuts = setupShortcuts({ availableTabs, canManageSystem });
  return (
    <EmptyState
      title="Set up monitoring"
      description={setupText({ status, canManageSystem })}
      data-testid="system-overview-setup"
      actions={
        shortcuts.length > 0 ? (
          <div className="flex flex-wrap justify-center gap-2">
            {shortcuts.map((shortcut, index) => (
              <Button
                key={shortcut.id}
                asChild
                size="sm"
                variant={index === 0 ? "primary" : "secondary"}
              >
                <Link to={`${tabHref(shortcut.tabId)}${shortcut.search ?? ""}`}>
                  {shortcut.label}
                </Link>
              </Button>
            ))}
          </div>
        ) : undefined
      }
    />
  );
};
