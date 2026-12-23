import { extensionScope } from "@checkstack/frontend-api";
import { pluginMetadata } from "@checkstack/healthcheck-common";
import {
  BannerDtoSchema,
  GroupStatusDtoSchema,
  SystemHealthDtoSchema,
  UptimeDtoSchema,
  defineStatusWidgetRenderer,
  pluginMetadata as statusPageMetadata,
} from "@checkstack/status-page-common";
import {
  BannerRenderer,
  GroupStatusRenderer,
  SystemHealthRenderer,
  UptimeRenderer,
} from "./HealthWidgets";

const ext = extensionScope({ plugin: pluginMetadata });

/**
 * The status-page widget renderers healthcheck owns: the overall banner, system
 * health, group status and uptime. Persisted layouts store these widget types
 * under the `statuspage` namespace (`statuspage.systemHealth`, ...), the alias
 * the backend registration declares too, so the ids are unchanged.
 *
 * ONE list feeds both entries: the full plugin (`index.tsx`, the admin app's
 * builder preview) and the lean public remote (`public-plugin.tsx`, the public
 * status page and the custom-domain bundle, which load no plugin up front).
 */
export const healthStatusPageExtensions = [
  defineStatusWidgetRenderer({
    scope: ext,
    idNamespace: statusPageMetadata.pluginId,
    id: "banner",
    dtoSchema: BannerDtoSchema,
    component: BannerRenderer,
  }),
  defineStatusWidgetRenderer({
    scope: ext,
    idNamespace: statusPageMetadata.pluginId,
    id: "systemHealth",
    dtoSchema: SystemHealthDtoSchema,
    component: SystemHealthRenderer,
  }),
  defineStatusWidgetRenderer({
    scope: ext,
    idNamespace: statusPageMetadata.pluginId,
    id: "groupStatus",
    dtoSchema: GroupStatusDtoSchema,
    component: GroupStatusRenderer,
  }),
  defineStatusWidgetRenderer({
    scope: ext,
    idNamespace: statusPageMetadata.pluginId,
    id: "uptime",
    dtoSchema: UptimeDtoSchema,
    component: UptimeRenderer,
  }),
];
