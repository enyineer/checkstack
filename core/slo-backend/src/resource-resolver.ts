import { namesToResources } from "@checkstack/backend-api";
import { countLabel } from "@checkstack/common";
import type { SloObjective } from "@checkstack/slo-common";

type LabelledObjective = Pick<
  SloObjective,
  "id" | "systemId" | "healthCheckConfigurationId" | "target" | "windowDays"
>;

/**
 * Names SLOs for the team-sharing and access-check pickers. An SLO has no name
 * of its own: it reads as its system, what it promises, and the check it
 * measures, so two SLOs of one system can be told apart and found by name.
 */
export function createSloResourceResolver({
  listObjectives,
  listSystems,
  getCheckName,
}: {
  listObjectives: () => Promise<LabelledObjective[]>;
  listSystems: () => Promise<{ systems: Array<{ id: string; name: string }> }>;
  getCheckName: (args: { objective: LabelledObjective }) => Promise<string | null>;
}) {
  const labels = async (objectives: LabelledObjective[]) => {
    if (objectives.length === 0) return new Map<string, string>();
    const { systems } = await listSystems();
    const systemNames = new Map(systems.map((system) => [system.id, system.name]));
    return new Map(
      await Promise.all(
        objectives.map(async (objective) => {
          const system = systemNames.get(objective.systemId) ?? "Unknown system";
          const check = await getCheckName({ objective });
          const promise = `${objective.target}% over ${countLabel({ count: objective.windowDays, singular: "day" })}`;
          return [objective.id, `${system}: ${promise}${check ? `, ${check}` : ""}`] as const;
        }),
      ),
    );
  };

  return {
    resolve: async ({ ids }: { ids: string[] }) => {
      const wanted = new Set(ids);
      const objectives = await listObjectives();
      return namesToResources({
        names: await labels(objectives.filter((objective) => wanted.has(objective.id))),
      });
    },
    search: async ({ query, limit }: { query: string; limit: number }) => {
      const needle = query.trim().toLowerCase();
      const matches = [...(await labels(await listObjectives()))]
        .filter(([, label]) => label.toLowerCase().includes(needle))
        .toSorted(([idA, a], [idB, b]) => a.localeCompare(b) || idA.localeCompare(idB));
      return {
        items: [...namesToResources({ names: new Map(matches.slice(0, limit)) }).values()],
        total: matches.length,
      };
    },
  };
}
