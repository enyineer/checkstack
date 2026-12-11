import React, { useMemo } from "react";
import {
  DashboardSlot,
  ExtensionComponent,
  ExtensionSlot,
  HomeSectionSlot,
  HomeTopSlot,
  accessApiRef,
  useApi,
  useSlotExtensions,
} from "@checkstack/frontend-api";
import { PageLayout } from "@checkstack/ui";
import { PageSkeleton } from "../components/AppSkeletons";
import { homeHeaderOwner, homeSections } from "./home-sections.logic";

/** Home's title when no section renders one (see `pageTitle`). */
const HOME_TITLE = "Home";

/**
 * The home route (`/`): the page title, the {@link HomeTopSlot} cards under
 * it, then every {@link HomeSectionSlot} section the visitor may see, stacked
 * by `order` (triage's "Needs attention" first, the user's pinned dashboards
 * below). With no section at all the {@link DashboardSlot} sections render
 * stacked.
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
  const sections = useMemo(
    () =>
      homeSections({
        sections: sectionExtensions.map((extension) => ({
          extensionId: extension.id,
          id: extension.metadata.id,
          order: extension.metadata.order,
          gate: extension.metadata.gate,
          pageTitle: extension.metadata.pageTitle,
        })),
        principal,
      }),
    [sectionExtensions, principal],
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

  const stack = sections.map((section) => {
    const extension = sectionExtensions.find(
      (candidate) => candidate.id === section.extensionId,
    );
    // A plain block wrapper: a section that fills its parent's height
    // (e.g. a full-height PageLayout) sizes to its content here instead
    // of stretching against the stack and pushing the next section away.
    return extension ? (
      <div key={extension.id} data-home-section={section.id}>
        <ExtensionComponent extension={extension} context={undefined} />
      </div>
    ) : null;
  });

  if (homeHeaderOwner({ sections }) === "section") {
    return <div className="space-y-10">{stack}</div>;
  }
  return (
    <PageLayout title={HOME_TITLE} maxWidth="5xl">
      <ExtensionSlot slot={HomeTopSlot} />
      <div className="space-y-10">{stack}</div>
    </PageLayout>
  );
}
