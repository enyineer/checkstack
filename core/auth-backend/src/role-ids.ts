/**
 * Built-in platform role ids. The constants live in `@checkstack/auth-common` so
 * the frontend shares them; this module re-exports them for the backend, and is
 * a leaf (no backend imports) so both the auth router and the
 * {@link RoleMembershipStore} can reference them without a circular import.
 */
export {
  ADMIN_ROLE_ID,
  VIEWER_ROLE_ID,
  RESPONDER_ROLE_ID,
  EDITOR_ROLE_ID,
  ANONYMOUS_ROLE_ID,
  APPLICATIONS_ROLE_ID,
  DEFAULT_ROLE_ID,
  LEGACY_USERS_ROLE_ID,
  isPresetRoleId,
} from "@checkstack/auth-common";
