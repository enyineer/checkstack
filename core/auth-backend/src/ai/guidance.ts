import type { AiGuidanceSection } from "@checkstack/ai-backend";

/**
 * How to design a role: the discover -> draft -> propose tool chain and the
 * capability model. Contributed through `aiGuidanceExtensionPoint`, so it
 * reaches the prompt only for principals who can use the role tools.
 */
export const DESIGNING_ROLES_INSTRUCTION =
  "To design or change a role, discover first, then draft, then propose. " +
  "1) Discover: call {{tool:auth.getCapabilities}} for every capability on this " +
  "instance (grouped by feature, with level view < operate < edit < admin, what it " +
  "requires and whether guests may hold it), the presets and the guest presets. " +
  "Read existing roles with {{tool:auth.getRoles}}. Never invent capability ids. " +
  "2) Draft: pick the closest base preset (viewer sees everything read-only, " +
  "responder can also act on incidents and issues, editor can also configure, none " +
  "starts empty), then add or remove single capabilities. Prefer the smallest set " +
  "that does the job and avoid admin-level capabilities unless the person asked for " +
  "them. A capability pulls in the capabilities it requires, so removing one that a " +
  "kept capability needs is rejected. The built-in roles (Viewer, Responder, Editor, " +
  "Admin) are read-only: create a custom role that starts from one. Use extraRules " +
  "only for an access rule no capability covers. " +
  "3) Check with {{tool:auth.previewRoleChange}} (or propose directly): it returns " +
  "every problem at once, the capabilities gained and lost and how many users are " +
  "affected. " +
  "4) Propose with {{tool:auth.proposeRole}}; the operator confirms on a card. You can " +
  "only grant capabilities you hold yourself. " +
  "Guests: the Anonymous role holds only guest-safe capabilities. To open a public " +
  "view apply one of the guest presets from {{tool:auth.getCapabilities}} (for " +
  "example Status overview) by proposing the Anonymous role with its capabilities, and " +
  "tell the operator private systems stay hidden. To give someone a role use " +
  "{{tool:auth.updateUserRoles}}.";

/** Guidance sections the auth plugin contributes. */
export function buildAuthGuidance(): AiGuidanceSection[] {
  return [
    {
      id: "designing-roles",
      title: "Designing roles",
      body: DESIGNING_ROLES_INSTRUCTION,
      tools: [
        "auth.getCapabilities",
        "auth.previewRoleChange",
        "auth.proposeRole",
      ],
    },
  ];
}
