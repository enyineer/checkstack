import { resolveRoute } from "@checkstack/common";
import { AuthApi } from "@checkstack/auth-common";
import { CatalogApi, catalogRoutes } from "@checkstack/catalog-common";
import { NotificationApi } from "@checkstack/notification-common";
import type { RpcClient } from "@checkstack/backend-api";
import type {
  EntityLinkProvider,
  EntityLinkResolution,
} from "@checkstack/embed-backend";

import { buildEntityLinkResolution, canonicalEntityRef } from "./service";
import type { BackstageLinkStore } from "./store";

/**
 * The Backstage entity-link provider for `embed.resolveEntityLinks`.
 *
 * It reads the caller's readable systems AS the caller (the user-scoped client),
 * then turns the stored component-to-system links plus name suggestions into
 * links scoped to what the caller may read (v5: "suggestions only show systems
 * you can read"). The embed platform owns the procedure and stays ignorant of
 * Backstage; this provider is the glue. It also supplies the "Open in
 * Checkstack" deep link from the catalog's route data, so the platform never
 * imports the catalog.
 *
 * A `home` surface is NOT entity-scoped: the host passes the viewer's own user
 * ref, which has no component links. The provider therefore resolves "my
 * systems" from the viewer's Checkstack identity - the systems their teams own
 * or edit (a manage-level grant) plus the systems they follow (directly or
 * through a followed group) - intersected with what they can read (plan v2,
 * decision 14).
 */

/** The qualified catalog resource type for a system. */
const SYSTEM_OBJECT_TYPE = "catalog.system";
/** The notification follow target type for a system. */
const SYSTEM_TARGET_TYPE = "catalog.system";
/** The notification follow target type for a catalog group. */
const GROUP_TARGET_TYPE = "catalog.group";
/** `listMyAccessibleResources` caps the ids per call. */
const ACCESS_CHUNK = 500;

/** The systems a viewer can manage (own or edit through a team grant). */
async function manageableSystemIds({
  userClient,
  systemIds,
}: {
  userClient: RpcClient;
  systemIds: readonly string[];
}): Promise<string[]> {
  if (systemIds.length === 0) return [];
  const auth = userClient.forPlugin(AuthApi);
  const out: string[] = [];
  for (let index = 0; index < systemIds.length; index += ACCESS_CHUNK) {
    const chunk = systemIds.slice(index, index + ACCESS_CHUNK);
    const { accessibleIds } = await auth.listMyAccessibleResources({
      objectType: SYSTEM_OBJECT_TYPE,
      resourceIds: [...chunk],
      action: "manage",
    });
    out.push(...accessibleIds);
  }
  return out;
}

/**
 * Resolve a home surface to the viewer's "my systems": the systems their teams
 * own or edit, plus the systems they follow (directly or through a followed
 * group), all intersected with what they can read. Never another viewer's data.
 */
async function resolveViewerSystems({
  userClient,
}: {
  userClient: RpcClient;
}): Promise<EntityLinkResolution> {
  const catalog = userClient.forPlugin(CatalogApi);
  const { systems } = await catalog.listSystems();
  const readableIds = new Set(systems.map((system) => system.id));

  const follows = await userClient.forPlugin(NotificationApi).listMyFollows();
  const followedSystemIds = follows
    .filter((follow) => follow.targetTypeId === SYSTEM_TARGET_TYPE)
    .map((follow) => follow.resourceKey);
  const followedGroupIds = new Set(
    follows
      .filter((follow) => follow.targetTypeId === GROUP_TARGET_TYPE)
      .map((follow) => follow.resourceKey),
  );
  let groupSystemIds: string[] = [];
  if (followedGroupIds.size > 0) {
    const groups = await catalog.listGroups();
    groupSystemIds = groups
      .filter((group) => followedGroupIds.has(group.id))
      .flatMap((group) => group.systemIds);
  }

  const managedSystemIds = await manageableSystemIds({
    userClient,
    systemIds: systems.map((system) => system.id),
  });

  const myIds = new Set<string>([
    ...managedSystemIds,
    ...followedSystemIds,
    ...groupSystemIds,
  ]);
  const systemIds = systems
    .filter((system) => myIds.has(system.id) && readableIds.has(system.id))
    .map((system) => system.id);
  return { links: [], boundSystemIds: systemIds, readableSystemIds: systemIds };
}

export function createBackstageEntityLinkProvider({
  store,
}: {
  store: BackstageLinkStore;
}): EntityLinkProvider {
  return {
    id: "backstage",
    urlFor({ systemId }) {
      return systemId === undefined
        ? resolveRoute(catalogRoutes.routes.home)
        : resolveRoute(catalogRoutes.routes.systemDetail, { systemId });
    },
    async resolve({ entityRefs, surface, userClient }) {
      if (surface === "home") {
        return resolveViewerSystems({ userClient });
      }
      const canonicalRefs = entityRefs.map((ref) => canonicalEntityRef({ entityRef: ref }));
      const { systems } = await userClient.forPlugin(CatalogApi).listSystems();
      const stored = await store.listForEntities(canonicalRefs);
      return buildEntityLinkResolution({
        entityRefs: canonicalRefs,
        storedLinks: stored,
        systems: systems.map((system) => ({ id: system.id, name: system.name })),
      });
    },
  };
}
