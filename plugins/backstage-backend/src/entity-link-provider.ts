import { resolveRoute } from "@checkstack/common";
import { AuthApi } from "@checkstack/auth-common";
import { CatalogApi, catalogRoutes } from "@checkstack/catalog-common";
import { NotificationApi } from "@checkstack/notification-common";
import type { RpcClient } from "@checkstack/backend-api";
import type {
  EntityLinkProvider,
  EntityLinkResolution,
} from "@checkstack/embed-backend-api";

import {
  SYSTEM_SUBJECT_TYPE,
  buildEntityLinkResolution,
  canonicalEntityRef,
  toSystemSubjects,
} from "./service";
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

type ReadableSystem = { id: string; name: string };

/**
 * The viewer's "my systems" among `systems` (which the viewer can already
 * read): the systems their teams own or edit plus the systems they follow
 * (directly or through a followed group). Never another viewer's data.
 */
async function mySystemIds({
  userClient,
  systems,
}: {
  userClient: RpcClient;
  systems: readonly ReadableSystem[];
}): Promise<string[]> {
  const catalog = userClient.forPlugin(CatalogApi);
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
  return systems
    .filter((system) => myIds.has(system.id) && readableIds.has(system.id))
    .map((system) => system.id);
}

/**
 * Resolve a home surface to the viewer's "my systems". Never another viewer's
 * data.
 */
async function resolveViewerSystems({
  userClient,
}: {
  userClient: RpcClient;
}): Promise<EntityLinkResolution> {
  const { systems } = await userClient.forPlugin(CatalogApi).listSystems();
  const systemIds = await mySystemIds({ userClient, systems });
  return {
    links: [],
    subjects: toSystemSubjects({
      boundSystemIds: systemIds,
      readableSystemIds: systemIds,
    }),
  };
}

/**
 * Resolve an instance-scope widget: EVERYTHING the viewer may read (the catalog
 * list is filtered by the viewer's own access, global rule or team grants), and
 * the optional filter applied on top. A filter can only narrow: the group's
 * members and "mine" are intersected with the readable list, so a filter naming
 * a group the viewer cannot see matches nothing instead of leaking it.
 */
async function resolveInstanceSystems({
  userClient,
  rpcClient,
  filter,
  environment,
}: {
  userClient: RpcClient;
  rpcClient: RpcClient;
  filter?: { groupId?: string; mineOnly?: boolean };
  environment: string;
}): Promise<EntityLinkResolution> {
  const catalog = userClient.forPlugin(CatalogApi);
  const { systems } = await catalog.listSystems();
  const readableSystemIds = systems.map((system) => system.id);
  let bound = new Set(readableSystemIds);
  // The environment narrows like a filter: a system not attached to the named
  // environment is out. The membership is read with the service client (an
  // environment's name and member ids are not per-viewer secrets and a
  // team-scoped viewer may hold no environment read rule), then INTERSECTED
  // with what the viewer reads, so it never widens. An instance with no
  // environment of that name is not narrowed (the entity cards' fallback).
  const environments = await rpcClient.forPlugin(CatalogApi).listEnvironments();
  const matched = environments.find(
    (candidate) => candidate.name.toLowerCase() === environment.toLowerCase(),
  );
  if (matched) {
    const members = new Set(matched.systemIds);
    bound = new Set([...bound].filter((id) => members.has(id)));
  }
  if (filter?.groupId !== undefined) {
    const groups = await catalog.listGroups();
    const members = new Set(
      groups
        .filter((group) => group.id === filter.groupId)
        .flatMap((group) => group.systemIds),
    );
    bound = new Set([...bound].filter((id) => members.has(id)));
  }
  if (filter?.mineOnly === true) {
    const mine = new Set(await mySystemIds({ userClient, systems }));
    bound = new Set([...bound].filter((id) => mine.has(id)));
  }
  return {
    links: [],
    subjects: toSystemSubjects({
      boundSystemIds: readableSystemIds.filter((id) => bound.has(id)),
      readableSystemIds,
      systemNames: Object.fromEntries(systems.map((system) => [system.id, system.name])),
    }),
    ...(matched ? { environmentId: matched.id } : {}),
  };
}

export function createBackstageEntityLinkProvider({
  store,
}: {
  store: BackstageLinkStore;
}): EntityLinkProvider {
  return {
    id: "backstage",
    label: "Backstage",
    async openUrl({ subject }) {
      const url =
        subject?.type === SYSTEM_SUBJECT_TYPE
          ? resolveRoute(catalogRoutes.routes.systemDetail, { systemId: subject.id })
          : resolveRoute(catalogRoutes.routes.home);
      return { url };
    },
    async resolve({ entityRefs, surface, scope, filter, userClient, rpcClient, environment }) {
      if (scope === "instance") {
        return resolveInstanceSystems({ userClient, rpcClient, filter, environment });
      }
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
