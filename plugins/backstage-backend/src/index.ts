import {
  coreServices,
  createBackendPlugin,
  type SafeDatabase,
} from "@checkstack/backend-api";
import { aiGuidanceExtensionPoint } from "@checkstack/ai-backend";
import { entityLinkProviderExtensionPoint } from "@checkstack/embed-backend";
import { gitopsProviderTypeExtensionPoint } from "@checkstack/gitops-backend";
import { backstageContract, pluginMetadata } from "@checkstack/backstage-common";

import { buildBackstageGuidance } from "./ai/guidance";
import { createBackstageEntityLinkProvider } from "./entity-link-provider";
import { createBackstageImportProviderType } from "./import-provider";
import { createBackstageRouter } from "./router";
import * as schema from "./schema";
import { createBackstageLinkStore } from "./store";

/**
 * The Backstage glue backend: the component-to-system link store (annotation
 * links + the audited ignore list), the review/reject procedures, and the
 * entity-link provider the embed platform resolves `resolveEntityLinks` through.
 * It imports the embed PLATFORM (never the reverse).
 */
export default createBackendPlugin({
  metadata: pluginMetadata,
  register(env) {
    env.registerInit({
      schema,
      deps: {
        rpc: coreServices.rpc,
        logger: coreServices.logger,
      },
      init: async ({ rpc, database, logger }) => {
        const db = database as SafeDatabase<typeof schema>;
        const store = createBackstageLinkStore({ db });
        const internalUrl = process.env.INTERNAL_URL || "http://localhost:3000";

        rpc.registerRouter(
          createBackstageRouter({ store, internalUrl }),
          backstageContract,
        );

        // Resolve host entity refs to systems for `embed.resolveEntityLinks`.
        env
          .getExtensionPoint(entityLinkProviderExtensionPoint)
          .register(createBackstageEntityLinkProvider({ store }));

        // The `backstage` GitOps import provider type (plan v2, decision 3):
        // GitOps owns provenance, ownership, the sync lock and orphan handling;
        // this type only reads the catalog and synthesizes System manifests.
        env
          .getExtensionPoint(gitopsProviderTypeExtensionPoint)
          .registerProviderType(createBackstageImportProviderType());

        // AI parity: the link review and reject are discoverable and doable by
        // agents (see `.claude/rules/ai-parity.md`).
        const aiGuidance = env.getExtensionPoint(aiGuidanceExtensionPoint);
        for (const section of buildBackstageGuidance()) {
          aiGuidance.register(section);
        }

        logger.debug("✅ Backstage backend initialized.");
      },
    });
  },
});

export { createBackstageLinkStore } from "./store";
export {
  buildEntityLinkResolution,
  suggestFor,
  type BackstageLinkRow,
  type SystemRef,
} from "./service";
