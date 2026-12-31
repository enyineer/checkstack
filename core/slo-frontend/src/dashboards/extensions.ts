import { Target } from "lucide-react";
import { extensionScope } from "@checkstack/frontend-api";
import { pluginMetadata } from "@checkstack/slo-common";
import { defineDashboardDataSource } from "@checkstack/dashboards-common";
import { SloApi, sloObjectivesDataSourceSpec } from "@checkstack/slo-common";
import {
  describeSloQuery,
  type SloObjectivesQuery,
} from "@checkstack/slo-common";
import { useSloObjectivesData } from "./useSloObjectivesData";

const scope = extensionScope({ plugin: pluginMetadata });

/** `slo.objectives`: SLO status table or daily availability / budget trends. */
export const sloObjectivesDataSource =
  defineDashboardDataSource<SloObjectivesQuery>({
    scope,
    spec: sloObjectivesDataSourceSpec,
    icon: Target,
    defaultQuery: () => ({ mode: "status", objectiveId: "" }),
    describeQuery: (query) => describeSloQuery({ query }),
    useQueryData: useSloObjectivesData,
    optionalReads: [
      SloApi.contract.getDailySnapshots,
      SloApi.contract.getObjectivesForSystem,
    ],
    loadEditor: () =>
      import("./SloObjectivesQueryEditor").then((m) => ({
        default: m.SloObjectivesQueryEditor,
      })),
  });
