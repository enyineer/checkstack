import { defineAccessRule, foreignResourceType } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";

/**
 * Triage access rules.
 *
 * None of the issue rules is team-scoped on its own: which SYSTEMS a caller sees
 * comes from each issue source's own gate (its global rule or the caller's team
 * grants), and acknowledging is additionally gated on READ access to the
 * system (`parent` on `catalog.system`, see the contract). Anonymous
 * visitors may hold `issues.read` (a guest Home shows current issues) and get
 * the same per-source gate with no team grants and no private systems.
 */
export const triageAccess = {
  /**
   * See the Home triage queue, issue counts and your own tasks; snooze for
   * yourself. Held globally, or satisfied per system by a team grant (see the
   * contract's `parentRecord` / `parent` modes).
   */
  issues: defineAccessRule({ plugin: pluginMetadata, resource: "issues", label: "Triage issue", labelPlural: "Triage issues", level: "read", description: "View triage problems and your tasks" }),
  /**
   * Acknowledge a system's current problems (shared, UI-only). An OPERATE rule:
   * acting on an existing problem without changing configuration. Replaces the
   * former `triage.acknowledgement.manage`. The per-system decision is READ
   * access to the system (`parent`), so a Responder can acknowledge what
   * they can see. Not granted by default: it belongs to the Responder level.
   *
   * Snooze and unsnooze are PERSONAL (they only change the caller's own Home),
   * so they stay on `issues.read`, decided per system like acknowledge.
   */
  acknowledge: defineAccessRule({ plugin: pluginMetadata, resource: "issues", label: "Triage issue", labelPlural: "Triage issues", level: "operate", description: "Acknowledge system problems on Home" }),
  /**
   * Create, list and revoke wall links (anonymous kiosk URLs for Home). Not
   * granted by default: a link shows its frozen systems to anyone holding the
   * URL, so only trusted managers should issue them. Not team-scoped.
   */
  wallLinks: defineAccessRule({ plugin: pluginMetadata, resource: "wall-link", label: "Wall link", labelPlural: "Wall links", level: "manage", description: "Create and revoke wall links" }),
  /**
   * Open a wall link without signing in. Granted to the anonymous role by
   * default; revoke it from anonymous to switch every wall link off at once.
   */
  wallView: defineAccessRule({ plugin: pluginMetadata, resource: "wall", label: "Wall", labelPlural: "Walls", level: "read", description: "View wall screens shared by link (public)", isPublic: true }),
};


/**
 * The qualified resource type acknowledge is authorized against. Spelled as a
 * string on purpose: triage is a platform plugin and must not import the
 * catalog's `*-common` package (dependency direction), and `parent`
 * takes a branded type, minted here with `foreignResourceType`.
 */
export const TRIAGE_SYSTEM_RESOURCE_TYPE = foreignResourceType({
  qualified: "catalog.system",
});
