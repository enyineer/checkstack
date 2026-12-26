import type { Gate } from "@checkstack/common";
import { dependencyAccess } from "@checkstack/dependency-common";

/**
 * Gate of the dependency map, shared by the route and every link INTO it (the
 * system hub's "Dependency map").
 */
export const dependencyMapGate: Gate = {
  anyRule: [dependencyAccess.dependency.read],
};
