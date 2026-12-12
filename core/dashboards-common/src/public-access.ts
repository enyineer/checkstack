import {
  isRuleGranted,
  resolveCapabilityClosure,
  resolveText,
  type CapabilityRegistry,
} from "@checkstack/common";
import type { DashboardDataSourceSpec } from "./building-blocks";

/** The capability id of "open a public dashboard without signing in". */
export const PUBLISHED_DASHBOARDS_CAPABILITY_ID = "dashboards.viewPublished";

/** What one data source needs from its viewer. */
export interface DataSourceRequirement {
  dataSourceId: string;
  label: string;
  /** Capability ids (not yet expanded to their `requires`). */
  capabilityIds: string[];
}

/**
 * The capabilities a data source needs: exactly the spec's declared
 * `requiredCapabilities` (an empty list means "needs nothing beyond viewing the
 * dashboard"). There is no inference: every spec declares its own list.
 */
export function resolveDataSourceRequirement({
  spec,
}: {
  spec: Pick<
    DashboardDataSourceSpec,
    "dataSourceId" | "label" | "requiredCapabilities"
  >;
}): DataSourceRequirement {
  return {
    dataSourceId: spec.dataSourceId,
    label: resolveText(spec.label),
    capabilityIds: [...spec.requiredCapabilities],
  };
}

/** One capability the Anonymous role lacks, and why a guest can't simply be given it. */
export interface MissingCapability {
  capabilityId: string;
  title: string;
  /** False: the capability cannot be granted to the Anonymous role at all. */
  publicSafe: boolean;
}

/** A source (a data source, or the dashboards plugin itself) a guest cannot fully use. */
export interface PublicAccessGap {
  /** A data source id, or `dashboards` for the public dashboard viewing itself. */
  source: string;
  label: string;
  missing: MissingCapability[];
}

/**
 * Which of the given data sources would return nothing for a guest: for each
 * required capability (and everything it `requires`, transitively) the
 * Anonymous role must hold every rule. Also checks that the Anonymous role may
 * open public dashboards at all. Pure; every gap is reported at once.
 *
 * `anonymousRules` are the qualified rule ids of the Anonymous role.
 */
export function findPublicAccessGaps({
  requirements,
  registry,
  anonymousRules,
}: {
  requirements: readonly DataSourceRequirement[];
  registry: CapabilityRegistry;
  anonymousRules: readonly string[];
}): PublicAccessGap[] {
  const gaps: PublicAccessGap[] = [];
  const missingFor = ({ ids }: { ids: readonly string[] }) => {
    const { capabilities } = resolveCapabilityClosure({ ids, registry });
    return capabilities
      .filter(
        (capability) =>
          !capability.ruleIds.every((rule) =>
            isRuleGranted({ granted: anonymousRules, rule }),
          ),
      )
      .map(
        (capability): MissingCapability => ({
          capabilityId: capability.id,
          title: capability.title,
          publicSafe: capability.publicSafe,
        }),
      );
  };

  const viewing = missingFor({ ids: [PUBLISHED_DASHBOARDS_CAPABILITY_ID] });
  if (viewing.length > 0) {
    gaps.push({
      source: "dashboards",
      label: "Opening public dashboards",
      missing: viewing,
    });
  }
  for (const requirement of requirements) {
    const missing = missingFor({ ids: requirement.capabilityIds });
    if (missing.length > 0) {
      gaps.push({
        source: requirement.dataSourceId,
        label: requirement.label,
        missing,
      });
    }
  }
  return gaps;
}

/** One readable sentence per gap, e.g. for a warning banner or an AI dry run. */
export function describePublicAccessGap({
  gap,
}: {
  gap: PublicAccessGap;
}): string {
  const names = gap.missing
    .map((m) => (m.publicSafe ? m.title : `${m.title} (cannot be granted to guests)`))
    .join(", ");
  return `${gap.label}: guests need ${names}.`;
}
