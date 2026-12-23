import { IaNodes, resolveText, type IaNodeId, type Text } from "@checkstack/common";
import { type IaSettingsSection } from "@checkstack/common/host";

/** A group of cards on a landing page. */
export interface LandingSection<R> {
  id: string;
  /** Heading; undefined for a single unlabelled group. */
  label?: string;
  routes: R[];
}

interface LandingRoute {
  path: string;
  nav: { group: string; label: Text; order: number };
}

function byOrder(a: LandingRoute, b: LandingRoute): number {
  return (
    a.nav.order - b.nav.order ||
    resolveText(a.nav.label).localeCompare(resolveText(b.nav.label))
  );
}

/**
 * Cards of a shell landing page. A level-1 node lists its visible children in
 * one group; Settings lists one group per settings section (Personal,
 * Organization, Platform), skipping empty sections. Pure.
 */
export function landingCards<R extends LandingRoute>({
  node,
  routes,
  settingsSections,
}: {
  node: IaNodeId;
  /** Visible listed routes (already access-filtered). */
  routes: readonly R[];
  settingsSections: readonly IaSettingsSection[];
}): LandingSection<R>[] {
  if (node === IaNodes.settings) {
    return settingsSections
      .map((section) => ({
        id: section.id,
        label: resolveText(section.label),
        routes: routes
          .filter((route) => route.nav.group === section.id)
          .toSorted(byOrder),
      }))
      .filter((section) => section.routes.length > 0);
  }
  const children = routes
    .filter((route) => route.nav.group === node)
    .toSorted(byOrder);
  return children.length === 0 ? [] : [{ id: node, routes: children }];
}
