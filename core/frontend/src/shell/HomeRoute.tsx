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
import { PageSkeleton } from "../components/AppSkeletons";
import { homeSections } from "./home-sections.logic";

/**
 * The home route (`/`): {@link HomeTopSlot}, then every
 * {@link HomeSectionSlot} section the visitor may see, stacked by `order`
 * (triage's "Needs attention" first, the user's pinned dashboards below).
 * With no section at all the {@link DashboardSlot} sections render stacked.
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
      <div className="space-y-8">
        <ExtensionSlot slot={HomeTopSlot} />
        <ExtensionSlot slot={DashboardSlot} />
      </div>
    );
  }

  return (
    <div className="space-y-10">
      <ExtensionSlot slot={HomeTopSlot} />
      {sections.map((section) => {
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
      })}
    </div>
  );
}
