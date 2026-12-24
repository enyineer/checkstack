import { createRegisteredContext } from "@checkstack/frontend-api";
import React from "react";
import {
  readyData,
  useGatedCustomQuery,
  usePluginClient,
} from "@checkstack/frontend-api";
import {
  AutomationApi,
  TARGET_LOOKUP_IDS_MAX,
  type TargetDimension,
  type TargetOption,
} from "@checkstack/automation-common";
import { chunkIds, collectTargetIds, type TargetNameLookup } from "../outcomes.logic";

/** Most ids one `searchTargetOptions` id lookup takes. */
const LOOKUP_CHUNK = TARGET_LOOKUP_IDS_MAX;

/** Outside a provider (tests, other pages) nothing has a name. */
const noNames: TargetNameLookup = () => NO_NAME;
const NO_NAME: string | undefined = undefined;

const TargetNamesContext = createRegisteredContext<TargetNameLookup>(
  "automation-frontend.TargetNamesContext",
  noNames,
);

/** The editor-wide target-id -> name lookup (undefined when unknown). */
export function useTargetNames(): TargetNameLookup {
  return React.useContext(TargetNamesContext);
}

/**
 * Names of `ids` in one dimension: one query (cached per id list) that looks
 * the ids up in chunks of {@link LOOKUP_CHUNK}. Only ids the caller can read
 * come back.
 */
function useIdNames({
  dimension,
  idsKey,
}: {
  dimension: TargetDimension;
  /** Sorted ids joined by newlines: the stable query input. */
  idsKey: string;
}): readonly TargetOption[] | undefined {
  const client = usePluginClient(AutomationApi);
  // Names are a label enhancement: a denied or failed lookup shows raw ids.
  const query = useGatedCustomQuery({
    reads: AutomationApi.contract.searchTargetOptions,
    gateInput: { dimension },
    queryKey: [
      [AutomationApi.pluginId, "searchTargetOptions"],
      { type: "ids-lookup", input: { dimension, ids: idsKey } },
    ],
    queryFn: async () => {
      const chunks = chunkIds({ ids: idsKey.split("\n"), size: LOOKUP_CHUNK });
      const results = await Promise.all(
        chunks.map((ids) => client.searchTargetOptions.call({ dimension, ids })),
      );
      return results.flatMap((result) => result.options);
    },
    enabled: idsKey.length > 0,
  });
  return readyData(query);
}

/**
 * Resolves the names of every target id the definition uses with ONE query
 * per dimension for the whole editor (rows read the result through context
 * and run no queries of their own). Each query looks its ids up by id
 * (`searchTargetOptions` with `ids`, chunked), so every readable id gets its
 * name however many there are.
 *
 * Query inputs are keyed by the sorted id list, so editing anything else in
 * the definition never refetches.
 *
 * For a place outside the editor; inside it, read `useTargetNames`.
 */
export function useTargetNamesOf(definition: unknown): TargetNameLookup {
  const ids = collectTargetIds(definition);
  const systems = useIdNames({ dimension: "systems", idsKey: ids.systems.join("\n") });
  const groups = useIdNames({ dimension: "groups", idsKey: ids.groups.join("\n") });
  const environments = useIdNames({
    dimension: "environments",
    idsKey: ids.environments.join("\n"),
  });
  const teams = useIdNames({ dimension: "teams", idsKey: ids.teams.join("\n") });

  return React.useMemo<TargetNameLookup>(() => {
    const byDimension = new Map<TargetDimension, Map<string, string>>();
    const add = (dimension: TargetDimension, options: readonly TargetOption[] | undefined) =>
      byDimension.set(dimension, new Map((options ?? []).map((o) => [o.id, o.name])));
    add("systems", systems);
    add("groups", groups);
    add("environments", environments);
    add("teams", teams);
    return ({ dimension, id }) => byDimension.get(dimension)?.get(id);
  }, [systems, groups, environments, teams]);
}

/** The names of the edited definition, for every card in it. */
export const TargetNamesProvider: React.FC<{
  definition: unknown;
  children: React.ReactNode;
}> = ({ definition, children }) => (
  <TargetNamesContext.Provider value={useTargetNamesOf(definition)}>
    {children}
  </TargetNamesContext.Provider>
);
