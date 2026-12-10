import React, { useCallback, useMemo } from "react";
import { useSearchParams } from "react-router";
import {
  DashboardSlot,
  ExtensionComponent,
  ExtensionSlot,
  HomeTopSlot,
  HomeViewSlot,
  useApi,
  usePluginClient,
  useSlotExtensions,
  useText,
  type Extension,
} from "@checkstack/frontend-api";
import { authApiRef, useAccessRules } from "@checkstack/auth-frontend";
import { TriageApi } from "@checkstack/triage-common";
import { SegmentedControl } from "@checkstack/ui";
import { PageSkeleton } from "../components/AppSkeletons";
import {
  HOME_VIEW_PARAM,
  allowedHomeViews,
  orderHomeViews,
  selectHomeView,
} from "./home-view.logic";

/**
 * The home route (`/`). Renders ONE {@link HomeViewSlot} view: `?view=<id>`
 * for this visit, else the view the user saved on the server (it follows them
 * across devices), else the lowest `order`. Choosing a view in the switch
 * saves it; a `?view=` link on its own never overwrites the saved choice.
 * With more than one view, a "Triage | Dashboard" switch is handed to the view
 * as `viewSwitch` so it sits in the view's own header. With no view at all the
 * {@link DashboardSlot} sections render stacked, as before.
 */
export function HomeRoute({
  pluginsInitializing,
}: {
  pluginsInitializing: boolean;
}): React.ReactElement {
  const viewExtensions = useSlotExtensions(HomeViewSlot);
  const [searchParams, setSearchParams] = useSearchParams();

  // The saved view (server). Same query as the triage plugin's badge and
  // scope hooks, so it is fetched once. Anonymous visitors have none: the
  // query is disabled and `isLoading` stays false. All hooks run on every
  // render (the query is only disabled, never skipped).
  const authApi = useApi(authApiRef);
  const { data: session } = authApi.useSession();
  const triageClient = usePluginClient(TriageApi);
  const preferencesQuery = triageClient.getHomePreferences.useQuery(undefined, {
    enabled: !!session?.user?.id,
    staleTime: 60_000,
    // A failing read must not hold Home behind a skeleton for long.
    retry: false,
  });
  const { mutate: savePreferences } =
    triageClient.setHomePreferences.useMutation();
  const savedView = preferencesQuery.data?.view ?? null;

  // Only the views this visitor may see: a guest without the triage rule
  // gets the dashboard instead of an "Access denied" Home.
  const { accessRules, loading: accessLoading } = useAccessRules();
  const t = useText();
  const views = useMemo(
    () =>
      allowedHomeViews({
        views: orderHomeViews({
          views: viewExtensions.map((extension) => ({
            extensionId: extension.id,
            id: extension.metadata.id,
            title: t(extension.metadata.title),
            order: extension.metadata.order,
            accessRule: extension.metadata.accessRule,
          })),
        }),
        grantedRules: accessRules,
      }),
    [viewExtensions, accessRules, t],
  );

  const urlView = searchParams.get(HOME_VIEW_PARAM);
  const active = selectHomeView({
    views,
    requested: urlView,
    saved: savedView,
  });

  const selectView = useCallback(
    (id: string) => {
      savePreferences({ view: id });
      setSearchParams((previous) => {
        const next = new URLSearchParams(previous);
        next.set(HOME_VIEW_PARAM, id);
        return next;
      });
    },
    [savePreferences, setSearchParams],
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

  // While the saved view is on its way (and the URL names none), render a
  // neutral skeleton rather than flash the default view first.
  if (urlView === null && preferencesQuery.isLoading) return <PageSkeleton />;
  // Which views are allowed is unknown until the rules arrive.
  if (accessLoading) return <PageSkeleton />;

  // While plugins still register, the wanted view may simply not be loaded
  // yet: wait rather than flash another view first.
  const wanted = urlView ?? savedView;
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
        <>
          <ExtensionSlot slot={HomeTopSlot} />
          <ExtensionComponent
            key={extension.id}
            extension={extension}
            context={{ viewSwitch }}
          />
        </>
      );
    }
  }
  if (pluginsInitializing) return <PageSkeleton />;
  return (
    <div className="space-y-8">
      <ExtensionSlot slot={HomeTopSlot} />
      <ExtensionSlot slot={DashboardSlot} />
    </div>
  );
}
