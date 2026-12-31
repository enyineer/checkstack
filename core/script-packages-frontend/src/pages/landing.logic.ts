/**
 * Which body the Script packages landing renders. The settings shell has
 * already narrowed the page to the sections the caller may see, so a user who
 * holds only the sandbox permission lands on the sandbox section instead of an
 * access-denied packages page.
 */
export type ScriptPackagesLandingBody = "packages" | "sandbox";

export function pickLandingBody({
  activeSectionId,
}: {
  /** The shell's active section; undefined outside the shell. */
  activeSectionId: string | undefined;
}): ScriptPackagesLandingBody {
  return activeSectionId === "sandbox" ? "sandbox" : "packages";
}
