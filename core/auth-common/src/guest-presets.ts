import {
  resolveCapabilityClosure,
  type CapabilityRegistry,
} from "@checkstack/common";

/**
 * A goal for the Anonymous (guest) role: a titled set of public-safe
 * capabilities an admin applies in one click ("let guests see degraded
 * systems"). Applying one sets these capabilities on the Anonymous role.
 *
 * The ids are plain strings because `auth-common` is a platform package and
 * must not import the domain packages that own the capabilities (see the
 * dependency-direction rule). They are validated against the live registry by
 * {@link validateGuestPresets}, which a unit test and `check:capabilities` run.
 */
export interface GuestAccessPreset {
  id: string;
  title: string;
  description: string;
  /** Public-safe capability ids; `requires` are added automatically on apply. */
  capabilityIds: readonly string[];
}

export const GUEST_ACCESS_PRESETS: readonly GuestAccessPreset[] = [
  {
    id: "published-pages-only",
    title: "Published pages only",
    description:
      "Visitors can open published status pages and wall screens they have a link to, nothing else.",
    capabilityIds: ["statuspage.viewPublished", "triage.viewWalls"],
  },
  {
    id: "degraded-systems",
    title: "Systems and their health",
    description:
      "Visitors can see all systems, how they are doing and what is wrong with them.",
    capabilityIds: [
      "catalog.viewSystems",
      "healthcheck.viewStatus",
      "dependency.viewDependencies",
      "anomaly.viewAnomalies",
      "triage.viewIssues",
    ],
  },
  {
    id: "status-overview",
    title: "Status overview",
    description:
      "Visitors can also see incidents, maintenances, SLOs, public dashboards, published status pages and wall screens.",
    capabilityIds: [
      "catalog.viewSystems",
      "healthcheck.viewStatus",
      "incident.view",
      "maintenance.view",
      "dependency.viewDependencies",
      "slo.viewSlos",
      "anomaly.viewAnomalies",
      "triage.viewIssues",
      "statuspage.viewPublished",
      "dashboards.viewPublished",
      "triage.viewWalls",
    ],
  },
];

export interface GuestPresetIssue {
  presetId: string;
  message: string;
}

/**
 * Check every guest preset against a capability registry: unique ids, a title
 * and description, at least one capability, every capability exists and is
 * public-safe, and so is everything it requires. Returns all issues at once.
 */
export function validateGuestPresets({
  presets = GUEST_ACCESS_PRESETS,
  registry,
}: {
  presets?: readonly GuestAccessPreset[];
  registry: CapabilityRegistry;
}): GuestPresetIssue[] {
  const issues: GuestPresetIssue[] = [];
  const seen = new Set<string>();
  for (const preset of presets) {
    if (seen.has(preset.id)) {
      issues.push({ presetId: preset.id, message: "Duplicate guest preset id." });
    }
    seen.add(preset.id);
    if (preset.title.trim() === "" || preset.description.trim() === "") {
      issues.push({ presetId: preset.id, message: "Needs a title and a description." });
    }
    if (preset.capabilityIds.length === 0) {
      issues.push({ presetId: preset.id, message: "Contains no permissions." });
    }
    const { capabilities, unknown } = resolveCapabilityClosure({
      ids: preset.capabilityIds,
      registry,
    });
    for (const id of unknown) {
      issues.push({ presetId: preset.id, message: `The permission "${id}" does not exist.` });
    }
    for (const capability of capabilities) {
      if (!capability.publicSafe) {
        issues.push({
          presetId: preset.id,
          message: `The permission "${capability.id}" is not safe for visitors who are not signed in, and neither may anything it needs be.`,
        });
      }
    }
  }
  return issues;
}
