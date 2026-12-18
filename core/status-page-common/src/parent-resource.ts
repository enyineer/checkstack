/**
 * The resource a status page INHERITS team access from: the one place the page
 * declares which resource type its widgets show and its access follows.
 *
 * A page follows the resources its widgets bind (a role on ANY shown resource
 * reads the page, changing it needs the Editor role on EVERY shown one). The
 * widgets themselves are contributed by domain plugins and name the resources
 * they bind through `boundResources`; this constant only names the type the
 * inheritance edge points at, which core must know when the page resource is
 * registered (before any contributor loads). It is written as plain strings on
 * purpose: status-page is a PLATFORM package and must not import the owning
 * domain's `*-common` (`dependencies.md`). Everything else (the edit-time gate,
 * the subscriber audience, the bound-resource collection) reads THIS value and
 * contains no catalog literal.
 *
 * The manage rule follows the platform keying rule (`rlac.md`): the rule of a
 * team-scopable resource is `<qualified resource type>.manage`.
 */
export const statusPageParentResource = {
  resourceType: "catalog.system",
  manageRule: "catalog.system.manage",
} as const;
