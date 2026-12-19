import { PRESET_ROLE_IDS, type PresetRoleId } from "@checkstack/common";

/**
 * Built-in platform role ids. Shared by the backend (storage, seeding) and the
 * frontend (read-only presets, hiding the Anonymous role from user pickers).
 */
export const ADMIN_ROLE_ID = "admin" satisfies PresetRoleId;
export const VIEWER_ROLE_ID = "viewer" satisfies PresetRoleId;
export const RESPONDER_ROLE_ID = "responder" satisfies PresetRoleId;
export const EDITOR_ROLE_ID = "editor" satisfies PresetRoleId;
export const ANONYMOUS_ROLE_ID = "anonymous";
export const APPLICATIONS_ROLE_ID = "applications";

/**
 * The role every new user (self-registered, admin-created or first external
 * login) receives. Fixed: there is no setting for it.
 */
export const DEFAULT_ROLE_ID = VIEWER_ROLE_ID;

/**
 * The id of the pre-1.0 default role ("Users"). Only the one-time conversion to
 * the preset model reads it; nothing creates this role any more.
 */
export const LEGACY_USERS_ROLE_ID = "users";

/** Whether `roleId` is one of the four built-in, read-only preset roles. */
export function isPresetRoleId({ roleId }: { roleId: string }): boolean {
  return (PRESET_ROLE_IDS as readonly string[]).includes(roleId);
}
