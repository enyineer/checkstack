import { createSlot } from "@checkstack/frontend-api";

/** What a team page section knows about the team it is shown on. */
export interface TeamDetailSectionContext {
  teamId: string;
  teamName: string;
  /** The caller manages this team (or manages every team). */
  canManageThisTeam: boolean;
}

/**
 * Sections other plugins add to a team's page under Settings > Teams and access,
 * below its members (e.g. the team's notification channels). Each section gates
 * and loads its own data and renders nothing when the caller may not see it;
 * the team page stays ignorant of the contributors.
 *
 * ```tsx
 * ext.slot(TeamDetailSectionsSlot, { id: "channels", component: TeamChannelsSection });
 * ```
 */
export const TeamDetailSectionsSlot = createSlot<TeamDetailSectionContext>(
  "plugin.auth.team-detail.sections",
);
