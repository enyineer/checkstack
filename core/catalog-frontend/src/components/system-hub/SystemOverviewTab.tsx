import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  accessApiRef,
  ExtensionComponent,
  ExtensionSlot,
  useApi,
  useSlotExtensions,
  type SlotExtensionEntry,
} from "@checkstack/frontend-api";
import { resolveRoute, type AccessRule } from "@checkstack/common";
import {
  catalogRoutes,
  SystemDetailsSlot,
  SystemOverviewCardsSlot,
  type System,
  type SystemOverviewCardContext,
} from "@checkstack/catalog-common";
import { Skeleton, cn } from "@checkstack/ui";

/** Cards that never report are revealed anyway after this long. */
const CARD_GRACE_MS = 8000;

type CardExtension = SlotExtensionEntry<typeof SystemOverviewCardsSlot>;

/** A card behind its read rule; without it the card reports settled and hides. */
const GatedCard: React.FC<{
  rule: AccessRule;
  extension: CardExtension;
  context: SystemOverviewCardContext;
}> = ({ rule, extension, context }) => {
  const accessApi = useApi(accessApiRef);
  const { allowed, loading } = accessApi.useAccess(rule);
  const { onLoadingChange } = context;
  useEffect(() => {
    if (!loading && !allowed) onLoadingChange(extension.id, false);
  }, [loading, allowed, onLoadingChange, extension.id]);
  if (loading || !allowed) return null;
  return <ExtensionComponent extension={extension} context={context} />;
};

/**
 * Overview: summary cards contributed through `SystemOverviewCardsSlot`
 * (full or half width), revealed together once every card settled so they
 * do not pop in one by one. Unmigrated `SystemDetailsSlot` fillers render in
 * an "Other" section for one release (deprecated, removed with P9).
 */
export const SystemOverviewTab: React.FC<{
  system: System;
  environmentId: string | null;
  rail: React.ReactNode;
}> = ({ system, environmentId, rail }) => {
  const cards = useSlotExtensions(SystemOverviewCardsSlot);
  const legacy = useSlotExtensions(SystemDetailsSlot);
  const ordered = useMemo(
    () =>
      cards.toSorted(
        (a, b) => (a.metadata?.order ?? 0) - (b.metadata?.order ?? 0),
      ),
    [cards],
  );

  const expected = ordered.length + legacy.length;
  const [reported, setReported] = useState<ReadonlySet<string>>(new Set());
  const [loadingIds, setLoadingIds] = useState<ReadonlySet<string>>(new Set());
  const [graceElapsed, setGraceElapsed] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setGraceElapsed(true), CARD_GRACE_MS);
    return () => clearTimeout(timer);
  }, [system.id]);

  const onLoadingChange = useCallback((sourceId: string, loading: boolean) => {
    setReported((prev) => (prev.has(sourceId) ? prev : new Set(prev).add(sourceId)));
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
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
      <div className="min-w-0">
        {pending && (
          <div className="space-y-4" aria-hidden="true">
            <Skeleton variant="card" />
            <Skeleton variant="card" />
          </div>
        )}
        <div className={pending ? "hidden" : "grid gap-4 md:grid-cols-2"}>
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
                {extension.metadata?.readAccess ? (
                  <GatedCard
                    rule={extension.metadata.readAccess}
                    extension={extension}
                    context={context}
                  />
                ) : (
                  <ExtensionComponent extension={extension} context={context} />
                )}
              </div>
            );
          })}
          {legacy.length > 0 && (
            <div className="space-y-4 md:col-span-2">
              <ExtensionSlot
                slot={SystemDetailsSlot}
                context={{ system, onLoadingChange }}
              />
            </div>
          )}
        </div>
        {!pending && expected === 0 && (
          <p className="text-sm text-muted-foreground">
            No summaries yet. Add health checks, SLOs or dashboards to this
            system and they show up here.
          </p>
        )}
      </div>
      {rail}
    </div>
  );
};
