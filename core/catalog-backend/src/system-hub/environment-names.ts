import type { EntityService } from "../services/entity-service";

/** Environment id -> name for one system, from catalog's own tables. */
export async function resolveSystemEnvironmentNames({
  entityService,
  systemId,
}: {
  entityService: Pick<EntityService, "getEnvironmentsForSystemPopulated">;
  systemId: string;
}): Promise<Map<string, string>> {
  const environments =
    await entityService.getEnvironmentsForSystemPopulated(systemId);
  return new Map(environments.map((env) => [env.id, env.name]));
}
