export type BumpType = "major" | "minor" | "patch";

/**
 * How the product version moves when no changeset names `@checkstack/release`.
 * Only fixes make a patch release. A major of a single package is a minor of the
 * product: a new major of Checkstack itself is a decision, made by naming
 * `@checkstack/release` in a changeset.
 */
export function releaseBump({
  bumps,
}: {
  bumps: readonly BumpType[];
}): "minor" | "patch" {
  return bumps.every((bump) => bump === "patch") ? "patch" : "minor";
}
