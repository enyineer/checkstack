/**
 * SHALLOW clone semantics, for the copy explaining itself to the author.
 *
 * Copied: name (suffixed), description, custom fields.
 *
 * Deliberately NOT copied: group and environment membership, tags, contacts,
 * links, dependencies, team grants, and health-check assignments. Those all
 * imply an ongoing relationship the copy has not earned, and duplicating
 * health-check assignments in particular would silently multiply probe volume
 * and notification noise with every clone.
 */
export const CLONE_SCOPE_NOTE =
  "Copies the description and custom fields only. Memberships, links, team access and health checks are not copied.";
