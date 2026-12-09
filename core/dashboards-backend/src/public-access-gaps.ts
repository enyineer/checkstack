import type { CapabilityDefinition } from "@checkstack/common";
import {
  findPublicAccessGaps,
  resolveDataSourceRequirement,
  type DashboardDataSourceSpec,
  type PublicAccessGap,
} from "@checkstack/dashboards-common";

/**
 * Which of the given data sources would show nothing to guests, given the
 * Anonymous role's rules and the capabilities registered on this instance.
 * Unknown data source ids are skipped (drafts are validated elsewhere).
 * Pure, so the router and the AI dry run share one tested decision.
 */
export function computePublicAccessGaps({
  dataSourceIds,
  getDataSource,
  capabilities,
  anonymousRules,
}: {
  dataSourceIds: readonly string[];
  getDataSource: (id: string) => DashboardDataSourceSpec | undefined;
  capabilities: readonly CapabilityDefinition[];
  anonymousRules: readonly string[];
}): PublicAccessGap[] {
  const requirements = [...new Set(dataSourceIds)].flatMap((id) => {
    const spec = getDataSource(id);
    return spec
      ? [resolveDataSourceRequirement({ spec })]
      : [];
  });
  return findPublicAccessGaps({
    requirements,
    registry: capabilities,
    anonymousRules,
  });
}
