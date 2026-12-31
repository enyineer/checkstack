import React, { useCallback, useMemo, useState } from "react";
import {
  matchRouteId,
  pluginRegistry,
  useRegisteredSettings,
  type PageCrumb,
  type PageSubject,
} from "@checkstack/frontend-api";
import {
  PageContextContext,
  type PageContextController,
} from "@checkstack/frontend-api/host";
import { useAppRoutes, type CurrentRoute } from "../current-route";
import {
  buildBreadcrumbs,
  parentCrumb,
  settingsTabRouteIds,
  type ShellCrumb,
} from "./breadcrumbs.logic";

const warnedMissingLabels = new Set<string>();
/** Dev-only: a route without `ia.label` renders no crumb; say so once. */
function warnMissingBreadcrumbLabel(routeId: string): void {
  if (!import.meta.env?.DEV || warnedMissingLabels.has(routeId)) return;
  warnedMissingLabels.add(routeId);
  console.warn(
    `[breadcrumbs] route "${routeId}" has no ia.label, so it is omitted from the breadcrumb trail.`,
  );
}

/** Breadcrumbs of the current page, read by the shell's breadcrumb row. */
export const BreadcrumbsContext = React.createContext<ShellCrumb[]>([]);

/**
 * Provides `usePageContext()` / `useBreadcrumbLabel()` /
 * `useDeclarePageSubjects()` for the current page and computes its IA
 * breadcrumbs (with runtime labels applied).
 */
export function PageContextProvider({
  current,
  children,
}: {
  current: CurrentRoute;
  children: React.ReactNode;
}): React.ReactElement {
  const [labels, setLabels] = useState<Record<string, string>>({});
  const [subjectsByOwner, setSubjectsByOwner] = useState<
    Record<string, PageSubject[]>
  >({});

  const setRouteLabel = useCallback(
    ({ routeId, label }: { routeId: string; label: string | undefined }) => {
      setLabels((prev) => {
        if (prev[routeId] === label) return prev;
        const next = { ...prev };
        if (label === undefined) delete next[routeId];
        else next[routeId] = label;
        return next;
      });
    },
    [],
  );
  const [insertedByOwner, setInsertedByOwner] = useState<
    Record<string, PageCrumb[]>
  >({});
  const setInsertedCrumbs = useCallback(
    ({
      ownerId,
      crumbs,
    }: {
      ownerId: string;
      crumbs: PageCrumb[] | undefined;
    }) => {
      setInsertedByOwner((prev) => {
        const next = { ...prev };
        if (crumbs === undefined) delete next[ownerId];
        else next[ownerId] = crumbs;
        return next;
      });
    },
    [],
  );
  const setSubjects = useCallback(
    ({
      ownerId,
      subjects,
    }: {
      ownerId: string;
      subjects: PageSubject[] | undefined;
    }) => {
      setSubjectsByOwner((prev) => {
        const next = { ...prev };
        if (subjects === undefined) delete next[ownerId];
        else next[ownerId] = subjects;
        return next;
      });
    },
    [],
  );

  const [withoutContent, setWithoutContentOwners] = useState<
    ReadonlySet<string>
  >(new Set());
  const setWithoutContent = useCallback(
    ({ ownerId, active }: { ownerId: string; active: boolean }) => {
      setWithoutContentOwners((prev) => {
        if (prev.has(ownerId) === active) return prev;
        const next = new Set(prev);
        if (active) next.add(ownerId);
        else next.delete(ownerId);
        return next;
      });
    },
    [],
  );
  const hasContent = withoutContent.size === 0;

  const settings = useRegisteredSettings();
  const tabRouteIds = useMemo(() => settingsTabRouteIds(settings), [settings]);
  const tree = pluginRegistry.getIaTree();
  const crumbs = useMemo(
    () =>
      buildBreadcrumbs({
        tree,
        routeId: current.route?.id,
        pathname: current.pathname,
        params: current.params,
        labels,
        inserted: Object.values(insertedByOwner).flat(),
        tabRouteIds,
        onMissingLabel: warnMissingBreadcrumbLabel,
      }),
    [
      tree,
      current.route?.id,
      current.pathname,
      current.params,
      labels,
      insertedByOwner,
      tabRouteIds,
    ],
  );

  const routes = useAppRoutes();
  const parentPage = useMemo(() => {
    const parent = parentCrumb({ crumbs });
    if (parent === undefined) return;
    const match = matchRouteId({ pathname: parent.to, routes });
    const gate = routes.find((route) => route.id === match?.routeId)?.gate;
    return gate === undefined ? parent : { ...parent, gate };
  }, [crumbs, routes]);

  const controller = useMemo<PageContextController>(
    () => ({
      value: {
        routeId: current.route?.id,
        path: current.pathname,
        params: current.params,
        trail: crumbs.map((crumb) => crumb.label),
        ...(parentPage === undefined ? {} : { parentPage }),
        subjects: Object.values(subjectsByOwner).flat(),
        hasContent,
      },
      setRouteLabel,
      setInsertedCrumbs,
      setSubjects,
      setWithoutContent,
    }),
    [
      current,
      crumbs,
      parentPage,
      subjectsByOwner,
      setRouteLabel,
      setInsertedCrumbs,
      setSubjects,
      setWithoutContent,
      hasContent,
    ],
  );

  return (
    <PageContextContext.Provider value={controller}>
      <BreadcrumbsContext.Provider value={crumbs}>
        {children}
      </BreadcrumbsContext.Provider>
    </PageContextContext.Provider>
  );
}
