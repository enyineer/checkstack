import { pluginMetadata } from "./plugin-metadata";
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
export const TeamDetailSectionsSlot = createSlot<TeamDetailSectionContext>({ plugin: pluginMetadata, id: "team-detail.sections" });

/** What a custom sign-in method's filler is told. */
export interface SignInMethodContext {
  /** The `slot` id of the strategy's `custom` client flow. A filler renders only its own. */
  slotId: string;
  /** The sign-in method's id and name. */
  strategyId: string;
  label: string;
  /** The `target` of the flow, when the strategy declared one. */
  target?: string;
  /** Where to land after a successful sign-in (already validated, same-origin). */
  returnPath: string;
}

/**
 * Renders the interaction of a sign-in method whose client flow is `custom`
 * (a passkey prompt, a device-code screen, an OTP step, ...). The strategy's
 * backend declares `clientFlow: { type: "custom", slot: "<pluginId>.<name>" }`
 * and its frontend plugin fills this slot with a component that renders only
 * when `context.slotId` is its own. The login page owns the chrome (title, back
 * button); the filler owns the body and finishes by navigating to `returnPath`.
 *
 * ```tsx
 * ext.slot(SignInMethodSlot, { id: "passkey", component: PasskeySignIn });
 * ```
 */
export const SignInMethodSlot = createSlot<SignInMethodContext>({ plugin: pluginMetadata, id: "sign-in-method" });
