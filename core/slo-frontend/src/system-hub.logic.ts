import { systemFilterHref } from "@checkstack/common";
import type { SystemTabState } from "@checkstack/catalog-common";
import { sloRoutes } from "@checkstack/slo-common";

/** SLOs tab state: total objectives, breaching ones in red. */
export function slosTabState({
  objectives,
  loading,
}: {
  objectives: ReadonlyArray<{ status: { isBreaching: boolean } }> | undefined;
  loading: boolean;
}): SystemTabState {
  const list = objectives ?? [];
  const problemCount = list.filter((item) => item.status.isBreaching).length;
  return { visible: list.length > 0, count: list.length, problemCount, loading };
}

/** Href of the SLO editor, narrowed to one system. */
export function addSloHref({ systemId }: { systemId: string }): string {
  return systemFilterHref({
    route: sloRoutes.routes.overview,
    systemId,
    query: { action: "create" },
  });
}
