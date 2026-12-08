import { Target } from "lucide-react";
import { defineDashboardDataSource } from "@checkstack/dashboards-common";
import { sloObjectivesDataSourceSpec } from "@checkstack/slo-common";
import {
  describeSloQuery,
  type SloObjectivesQuery,
} from "@checkstack/slo-common";
import { useSloObjectivesData } from "./useSloObjectivesData";

/** `slo.objectives`: SLO status table or daily availability / budget trends. */
export const sloObjectivesDataSource =
  defineDashboardDataSource<SloObjectivesQuery>({
    spec: sloObjectivesDataSourceSpec,
    icon: Target,
    defaultQuery: () => ({ mode: "status", objectiveId: "" }),
    describeQuery: (query) => describeSloQuery({ query }),
    useQueryData: useSloObjectivesData,
    loadEditor: () =>
      import("./SloObjectivesQueryEditor").then((m) => ({
        default: m.SloObjectivesQueryEditor,
      })),
  });
