import { createFrontendPlugin } from "@checkstack/frontend-api";
import {
  cacheSettingsSection,
  pluginMetadata,
} from "@checkstack/cache-common";

export const cachePlugin = createFrontendPlugin({
  metadata: pluginMetadata,
  // No routes: the Cache section lives on the queue plugin's Settings >
  // Queue and cache page, contributed by page id.
  settings: {
    sections: [
      {
        contribution: cacheSettingsSection,
        load: () =>
          import("./components/CacheSettingsSection").then((m) => ({
            default: m.CacheSettingsSection,
          })),
      },
    ],
  },
});
