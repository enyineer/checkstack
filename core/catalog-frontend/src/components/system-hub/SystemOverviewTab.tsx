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
import { resolveRoute, type Gate } from "@checkstack/common";
import {
  catalogRoutes,
  SystemOverviewCardsSlot,
  type System,
  type SystemOverviewCardContext,
} from "@checkstack/catalog-common";
import { Button, EmptyState, Skeleton, cn } from "@checkstack/ui";
import { useHubReadAccess } from "./hubReadGate";
import { setupShortcuts } from "./setupMonitoring.logic";

/** Cards that never report are revealed anyway after this long. */
const CARD_GRACE_MS = 8000;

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
}> = ({ system, environmentId, rail, canManageSystem, availableTabs }) => {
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
  const [graceElapsed, setGraceElapsed] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setGraceElapsed(true), CARD_GRACE_MS);
    return () => clearTimeout(timer);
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

  const pending =
    expected > 0 &&
    !graceElapsed &&
    (reported.size < expected || loadingIds.size > 0);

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
                className={cn(
                  "min-w-0 empty:hidden",
                  extension.metadata?.width === "full" && "md:col-span-2",
                )}
              >
                {extension.metadata?.readGate ? (
                  <GatedCard
                    gate={extension.metadata.readGate}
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
}> = ({ canManageSystem, availableTabs, tabHref }) => {
  const shortcuts = setupShortcuts({ availableTabs, canManageSystem });
  return (
    <EmptyState
      title="Set up monitoring"
      description={
        canManageSystem
          ? "Nothing is monitored on this system yet, so there is no status to show. Start with one of these."
          : "Nothing is monitored on this system yet, so there is no status to show."
      }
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
