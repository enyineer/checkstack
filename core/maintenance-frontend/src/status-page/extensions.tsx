import { extensionScope } from "@checkstack/frontend-api";
import { pluginMetadata } from "@checkstack/maintenance-common";
import {
  MaintenanceDtoSchema,
  PublicEventDetailSlot,
  StatusPageApi,
  defineStatusWidgetRenderer,
  pluginMetadata as statusPageMetadata,
} from "@checkstack/status-page-common";
import { MaintenanceRenderer } from "./MaintenanceWidget";
import { PublicMaintenanceDetailView } from "./MaintenanceDetailView";
import { MAINTENANCE_DETAIL_KIND } from "./public-status";

const ext = extensionScope({ plugin: pluginMetadata });

/**
 * What maintenance contributes to the PUBLIC status page: the renderer of the
 * `maintenance` widget (persisted under the `statuspage` namespace, the alias the
 * backend registration declares too, so stored layouts are unchanged) and the
 * public maintenance detail page.
 *
 * ONE list feeds both entries: the full plugin (`index.tsx`, the admin app's
 * builder preview) and the lean public remote (`public-plugin.tsx`, the public
 * status page and the custom-domain bundle, which load no plugin up front).
 */
export const maintenanceStatusPageExtensions = [
  defineStatusWidgetRenderer({
    scope: ext,
    idNamespace: statusPageMetadata.pluginId,
    id: "maintenance",
    dtoSchema: MaintenanceDtoSchema,
    component: MaintenanceRenderer,
  }),
  ext.slot(PublicEventDetailSlot, {
    id: "public-detail.maintenance",
    component: PublicMaintenanceDetailView,
    // Declared, not gating: the page reads the public endpoint, and the lean
    // public bundle's visitor holds no rule a gate could check (the endpoint
    // enforces published + visibility itself).
    optionalReads: [StatusPageApi.contract.getPublishedMaintenance],
    metadata: { kind: MAINTENANCE_DETAIL_KIND },
  }),
];
