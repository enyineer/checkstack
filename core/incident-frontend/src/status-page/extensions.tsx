import { extensionScope } from "@checkstack/frontend-api";
import { pluginMetadata } from "@checkstack/incident-common";
import {
  IncidentsDtoSchema,
  PublicEventDetailSlot,
  StatusPageApi,
  defineStatusWidgetRenderer,
  pluginMetadata as statusPageMetadata,
} from "@checkstack/status-page-common";
import { IncidentsRenderer } from "./IncidentsWidget";
import { PublicIncidentDetailView } from "./IncidentDetailView";
import { INCIDENT_DETAIL_KIND } from "./public-status";

const ext = extensionScope({ plugin: pluginMetadata });

/**
 * What incident contributes to the PUBLIC status page: the renderer of the
 * `incidents` widget (persisted under the `statuspage` namespace, the alias the
 * backend registration declares too, so stored layouts are unchanged) and the
 * public incident detail page.
 *
 * ONE list feeds both entries: the full plugin (`index.tsx`, the admin app's
 * builder preview) and the lean public remote (`public-plugin.tsx`, the public
 * status page and the custom-domain bundle, which load no plugin up front).
 */
export const incidentStatusPageExtensions = [
  defineStatusWidgetRenderer({
    scope: ext,
    idNamespace: statusPageMetadata.pluginId,
    id: "incidents",
    dtoSchema: IncidentsDtoSchema,
    component: IncidentsRenderer,
  }),
  ext.slot(PublicEventDetailSlot, {
    id: "public-detail.incident",
    component: PublicIncidentDetailView,
    // Declared, not gating: the page reads the public endpoint, and the lean
    // public bundle's visitor holds no rule a gate could check (the endpoint
    // enforces published + visibility itself).
    optionalReads: [StatusPageApi.contract.getPublishedIncident],
    metadata: { kind: INCIDENT_DETAIL_KIND },
  }),
];
