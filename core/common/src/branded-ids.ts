/**
 * Nominal ids for the registries plugins contribute to.
 *
 * Each is a string at runtime (and in every persisted row, GitOps manifest and
 * API payload - branding changes types only), but a plain string is NOT
 * assignable to it. The id is minted ONCE, at the definition site, and every
 * other site references the definition (or its branded id), so a typo or a
 * second hand-written copy of the string fails typecheck instead of silently
 * pointing at nothing.
 *
 * Same pattern as `ResourceType` in `access-utils.ts`.
 */

/**
 * The local id of an automation artifact type (`"incident"`). Minted by
 * `defineArtifactType` in `@checkstack/automation-backend`; the registry
 * qualifies it with the owning plugin id (`incident.incident`).
 */
export type ArtifactTypeId = string & { readonly __artifactTypeId: unique symbol };

/**
 * The kind of a reactive automation entity (`"incident"`, `"health"`). Minted
 * once by the `entityKind` call next to the entity definition; persisted in
 * the entity transition log, so the string never changes.
 */
export type EntityKind = string & { readonly __entityKind: unique symbol };

/**
 * The provider-safe name of an AI tool (`incident_list`). Only the AI tool
 * registry mints it (from a dotted `<plugin>.<tool>` name), so a raw string a
 * model echoes back cannot reach a registry lookup without being resolved.
 */
export type ToolName = string & { readonly __toolName: unique symbol };

/**
 * The one place a plain string becomes a brand. A brand is a compile-time tag
 * on a string, so minting it is an identity function the compiler is told to
 * trust; every public minter below names its brand, and nothing else in the
 * codebase casts to one.
 */
function mintBrand<TBrand extends string>(value: string): TBrand {
  return value as TBrand;
}

/** Mint an {@link ArtifactTypeId}. Call once, at the artifact type definition. */
export function artifactTypeId(id: string): ArtifactTypeId {
  return mintBrand<ArtifactTypeId>(id);
}

/** Mint an {@link EntityKind}. Call once, at the entity definition. */
export function entityKind(kind: string): EntityKind {
  return mintBrand<EntityKind>(kind);
}

/** Mint a {@link ToolName}. Only the AI tool registry calls this. */
export function mintToolName(name: string): ToolName {
  return mintBrand<ToolName>(name);
}
