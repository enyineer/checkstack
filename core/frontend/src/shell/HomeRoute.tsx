import React, { useCallback, useMemo, useState } from "react";
import { useSearchParams } from "react-router";
import {
  DashboardSlot,
  ExtensionComponent,
  ExtensionSlot,
  HomeViewSlot,
  useSlotExtensions,
  type Extension,
} from "@checkstack/frontend-api";
import { SegmentedControl } from "@checkstack/ui";
import { PageSkeleton } from "../components/AppSkeletons";
import {
  HOME_VIEW_PARAM,
  HOME_VIEW_STORAGE_KEY,
  orderHomeViews,
  selectHomeView,
} from "./home-view.logic";

function readStoredView(): string | null {
  try {
    return globalThis.localStorage?.getItem(HOME_VIEW_STORAGE_KEY) ?? null;
  } catch {
    return null;
  }
}

function writeStoredView(id: string): void {
  try {
    globalThis.localStorage?.setItem(HOME_VIEW_STORAGE_KEY, id);
  } catch {
    // Storage unavailable (private mode): the URL still carries the choice.
  }
}

/**
 * The home route (`/`). Renders ONE {@link HomeViewSlot} view: `?view=<id>`,
 * else the user's last choice (localStorage), else the lowest `order`. With
 * more than one view, a "Triage | Dashboard" switch is handed to the view as
 * `viewSwitch` so it sits in the view's own header. With no view at all the
 * {@link DashboardSlot} sections render stacked, as before.
 */
export function HomeRoute({
  pluginsInitializing,
}: {
  pluginsInitializing: boolean;
}): React.ReactElement {
  const viewExtensions = useSlotExtensions(HomeViewSlot);
  const [searchParams, setSearchParams] = useSearchParams();
  const [stored, setStored] = useState<string | null>(readStoredView);

  const views = useMemo(
    () =>
      orderHomeViews({
        views: viewExtensions.map((extension) => ({
          extensionId: extension.id,
          id: extension.metadata.id,
          title: extension.metadata.title,
          order: extension.metadata.order,
        })),
      }),
    [viewExtensions],
  );

  const active = selectHomeView({
    views,
    requested: searchParams.get(HOME_VIEW_PARAM),
    stored,
  });

  const selectView = useCallback(
    (id: string) => {
      writeStoredView(id);
      setStored(id);
      setSearchParams((previous) => {
        const next = new URLSearchParams(previous);
        next.set(HOME_VIEW_PARAM, id);
        return next;
      });
    },
    [setSearchParams],
  );

  const options = useMemo(
    () => views.map((view) => ({ value: view.id, label: view.title })),
    [views],
  );
  const activeId = active?.id;
  const viewSwitch = useMemo(
    () =>
      options.length > 1 && activeId ? (
        <SegmentedControl
          ariaLabel="Home view"
          size="sm"
          options={options}
          value={activeId}
          onValueChange={selectView}
        />
      ) : null,
    [options, activeId, selectView],
  );

  // While plugins still register, the wanted view may simply not be loaded
  // yet: wait rather than flash another view first.
  const wanted = searchParams.get(HOME_VIEW_PARAM) ?? stored;
  if (
    pluginsInitializing &&
    wanted !== null &&
    !views.some((view) => view.id === wanted)
  ) {
    return <PageSkeleton />;
  }

  if (active) {
    const extension = viewExtensions.find(
      (candidate) => candidate.id === active.extensionId,
    ) as Extension<typeof HomeViewSlot> | undefined;
    if (extension) {
      return (
        <ExtensionComponent
          key={extension.id}
          extension={extension}
          context={{ viewSwitch }}
        />
      );
    }
  }
  if (pluginsInitializing) return <PageSkeleton />;
  return (
    <div className="space-y-8">
      <ExtensionSlot slot={DashboardSlot} />
    </div>
  );
}
