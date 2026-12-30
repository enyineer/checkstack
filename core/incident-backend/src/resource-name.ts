import { formatIncidentReference } from "@checkstack/incident-common";
import * as schema from "./schema";

export const incidentNameColumns = {
  id: schema.incidents.id,
  number: schema.incidents.number,
  title: schema.incidents.title,
};

/** An incident as pickers, team grants and the assistant's cards name it: "INC-12 Checkout errors". */
export function toIncidentResource({
  id,
  number,
  title,
}: {
  id: string;
  number: number;
  title: string;
}): { id: string; name: string } {
  return { id, name: `${formatIncidentReference({ number })} ${title}` };
}
