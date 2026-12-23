/**
 * The parts CI splits the suite into (`CHECKSTACK_E2E_PART`). Playwright runs a
 * project that others depend on in full on EVERY shard, so the parallel specs
 * are only split when nothing waits for them.
 */
const GLOBAL_STATE_PROJECTS: ReadonlySet<string> = new Set(["global-state", "global-state-guard"]);

interface PartProject {
  name?: string;
  dependencies?: string[];
}

export function projectsOfPart<P extends PartProject>({
  part,
  projects,
}: {
  part: string | undefined;
  projects: P[];
}): P[] {
  if (part === undefined || part === "") return projects;
  const isGlobal = (project: P) => GLOBAL_STATE_PROJECTS.has(project.name ?? "");
  if (part === "parallel") return projects.filter((project) => !isGlobal(project));
  if (part === "global-state") {
    return projects
      .filter((project) => isGlobal(project) || project.name === "setup-admin")
      .map((project) =>
        isGlobal(project)
          ? {
              ...project,
              // The parallel specs run on other machines, with their own database.
              dependencies: [
                "setup-admin",
                ...(project.dependencies ?? []).filter((name) =>
                  GLOBAL_STATE_PROJECTS.has(name),
                ),
              ],
            }
          : project,
      );
  }
  throw new Error(
    `CHECKSTACK_E2E_PART is "${part}"; use "parallel" or "global-state", or leave it unset.`,
  );
}
