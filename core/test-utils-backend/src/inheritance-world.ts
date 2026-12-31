import { testPluginMetadata } from "@checkstack/common";
import { testRuleIds } from "@checkstack/common/host";
import type { RpcContext } from "@checkstack/backend-api";
import type { InheritanceKind, ObjectTuple, TestRule } from "@checkstack/common";
import { createFakeAuth, INHERITANCE_PARENT_TYPE } from "./fake-auth";
import { createMockRpcContext } from "./mock-rpc-context";

/**
 * An in-memory world for testing team-access inheritance END TO END through a
 * plugin's real router and the platform `autoAuthMiddleware`.
 *
 * The auth service it hands out is a {@link createFakeAuth} whose verdicts come
 * from the SAME pure `evaluateAccess` the auth backend runs, over relation
 * tuples, team memberships and the child -> parent links of ONE child type. So
 * a test pins the contract a plugin's procedures declare (rule levels,
 * `instanceAccess` modes) against the shared decision engine with no database.
 *
 * Reference use: `core/incident-backend/src/team-inheritance.test.ts` (the
 * pattern) and the `team-inheritance.test.ts` of each configuration plugin.
 */

export { PRIVATE_MARKER, teamRole } from "./fake-auth";

export interface InheritanceWorld {
  /** The child type under test, e.g. `dashboards.dashboard`. */
  childType: string;
  kind: InheritanceKind;
  /** Place a team role (or privacy marker) on a system. */
  setSystemTuples(args: { systemId: string; tuples: ObjectTuple[] }): void;
  /** Place direct tuples on a child. */
  setChildTuples(args: { childId: string; tuples: ObjectTuple[] }): void;
  /** Put a user on teams. */
  setTeams(args: { userId: string; teamIds: string[] }): void;
  /** The systems a child is linked to (what the plugin's `parentsOf` returns). */
  setLinks(args: { childId: string; systemIds: string[] }): void;
  links: Map<string, string[]>;
  /** The fake auth service. */
  auth: RpcContext["auth"];
  /** An RPC context for a caller holding only the given global rules. */
  caller(args: {
    userId: string;
    rules?: readonly TestRule[];
    pluginId: string;
  }): RpcContext;
}

/** Build a world for ONE inheriting child type. */
export function createInheritanceWorld({
  childType,
  kind,
}: {
  childType: string;
  kind: InheritanceKind;
}): InheritanceWorld {
  const fake = createFakeAuth({ inheritance: { childType, kind } });

  return {
    childType,
    kind,
    links: fake.links,
    auth: fake.auth,
    setSystemTuples: ({ systemId, tuples }) => {
      fake.setTuples({
        objectType: INHERITANCE_PARENT_TYPE,
        objectId: systemId,
        tuples,
      });
    },
    setChildTuples: ({ childId, tuples }) => {
      fake.setTuples({ objectType: childType, objectId: childId, tuples });
    },
    setTeams: fake.setTeams,
    setLinks: fake.setLinks,
    caller: ({ userId, rules = [], pluginId }) => {
      const context = createMockRpcContext({
        pluginMetadata: testPluginMetadata({ pluginId }),
        user: { type: "user", id: userId, accessRules: testRuleIds({ rules }) },
      });
      return { ...context, auth: fake.auth };
    },
  };
}
