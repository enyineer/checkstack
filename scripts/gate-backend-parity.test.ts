import { describe, expect, test } from "bun:test";
import { z } from "zod";
import {
  implementContract,
  readScopeOf,
  type RpcContext,
} from "../core/backend-api/src/index";
import {
  defineResource,
  evaluateGate,
  NO_TEAM_GRANTS,
  proc,
  teamGrantTypes,
  teamRoleSatisfies,
  type GatePrincipal,
  type InstanceAccess,
  type TeamRole,
} from "../core/common/src/index";
import {
  anonymousPrincipal,
  callRouter,
  servicePrincipal,
  teamPrincipal,
  userPrincipal,
} from "../core/test-utils-backend/src/index";

/**
 * A `{ procedure }` gate (route guard, sidebar, page, palette command) and the
 * backend must agree: whoever the RPC middleware lets call the procedure on an
 * object they hold can open the surface, and nobody else can. The gate used to
 * count only manage-level team grants, so a team Viewer never reached a page
 * whose read the backend answered, nor a Responder one whose action it accepted.
 *
 * Every instance mode and level runs through the REAL middleware
 * (`implementContract`) for a global-rule holder, each team role, a creator, a
 * member with no grant and a guest. A service account passes the backend's rule
 * check and never sees a gate, so it is pinned separately.
 */

const LEVELS = ["read", "operate", "manage"] as const;
type Level = (typeof LEVELS)[number];

const widget = defineResource({
  plugin: { pluginId: "demo" },
  id: "widget",
  label: "Widget",
  labelPlural: "Widgets",
  levels: {
    read: { description: "r" },
    operate: { description: "o" },
    manage: { description: "m" },
  },
});
const parent = defineResource({
  plugin: { pluginId: "demo" },
  id: "rack",
  label: "Rack",
  labelPlural: "Racks",
  levels: {
    read: { description: "r" },
    operate: { description: "o" },
    manage: { description: "m" },
  },
});

const base = {
  userType: "authenticated" as const,
  operationType: "mutation" as const,
  ai: { exclude: "Test fixture." },
  docs: { summary: "Fixture" },
};
const Input = z.object({
  id: z.string().optional(),
  parentId: z.string().optional(),
  teamId: z.string().optional(),
});
const Output = z.object({ id: z.string() });

/** One procedure of the given mode and level. */
function build({ level, instanceAccess }: { level: Level; instanceAccess: InstanceAccess }) {
  const contract = {
    run: proc({ ...base, access: [widget.rules[level]], instanceAccess })
      .input(Input)
      .output(Output),
  };
  const os = implementContract(contract);
  const router = os.router({
    run: os.run.handler(async ({ context }: { context: RpcContext }) => {
      if (instanceAccess.by === "listFilter") readScopeOf({ context });
      return { id: "new" };
    }),
  });
  return { contract, router };
}

const MODES: Record<string, { config: InstanceAccess; on: "widget" | "rack" }> = {
  global: { config: { by: "global" }, on: "widget" },
  id: { config: { by: "id", idParam: "id" }, on: "widget" },
  listFilter: { config: { by: "listFilter" }, on: "widget" },
  type: { config: { by: "type" }, on: "widget" },
  parent: { config: { by: "parent", type: parent.type, idParam: "parentId" }, on: "rack" },
  "create for a parent": {
    config: {
      by: "create",
      teamIdParam: "teamId",
      idField: "id",
      parent: { type: parent.type, idParam: "parentId" },
    },
    on: "rack",
  },
};

const ROLES: TeamRole[] = ["viewer", "responder", "editor", "owner"];

function gatePrincipal(overrides: Partial<GatePrincipal>): GatePrincipal {
  return {
    isAuthenticated: true,
    accessRules: [],
    isInAnyTeam: true,
    managesAnyTeam: false,
    teamGrants: NO_TEAM_GRANTS,
    ...overrides,
  };
}

async function accepted(call: Promise<unknown>): Promise<boolean> {
  try {
    await call;
    return true;
  } catch (error) {
    const code = error instanceof Error && "code" in error ? String(error.code) : String(error);
    if (code === "FORBIDDEN" || code === "UNAUTHORIZED") return false;
    throw error;
  }
}

const input = { id: "w1", parentId: "r1", teamId: "team-1" };

for (const [mode, { config, on }] of Object.entries(MODES)) {
  describe(`gate and backend agree: ${mode}`, () => {
    for (const level of LEVELS) {
      const { contract, router } = build({ level, instanceAccess: config });
      const gate = { procedure: contract.run };
      const type = on === "rack" ? parent.type : widget.type;
      const objectId = on === "rack" ? "r1" : "w1";

      test(`${level}: each team role`, async () => {
        for (const role of ROLES) {
          const backend = await accepted(
            callRouter({
              procedure: router.run,
              input,
              as: teamPrincipal({ grants: [{ objectType: type, objectId, role }] }),
            }),
          );
          const typesAt = (action: Level) =>
            teamRoleSatisfies({ role, action }) ? [type] : [];
          const surface = evaluateGate({
            gate,
            principal: gatePrincipal({
              teamGrants: teamGrantTypes({
                read: typesAt("read"),
                operate: typesAt("operate"),
                manage: typesAt("manage"),
              }),
            }),
          });
          expect({ role, surface }).toEqual({ role, surface: backend });
        }
      });

      test(`${level}: the global rule, no grant at all, and a guest`, async () => {
        // The parent half of a `parent` procedure is a rule of its own.
        const rules = [widget.rules[level].qualifiedId, parent.rules.read.qualifiedId];
        const cases = [
          { as: userPrincipal({ rules }), principal: gatePrincipal({ accessRules: rules }), expected: true },
          { as: userPrincipal({ rules: [] }), principal: gatePrincipal({}), expected: false },
          {
            as: anonymousPrincipal({ rules }),
            principal: gatePrincipal({ isAuthenticated: false, accessRules: rules }),
            expected: false,
          },
        ];
        for (const { as, principal, expected } of cases) {
          expect(await accepted(callRouter({ procedure: router.run, input, as }))).toBe(expected);
          expect(evaluateGate({ gate, principal })).toBe(expected);
        }
      });

      test(`${level}: a service passes the backend's rule check`, async () => {
        expect(
          await accepted(callRouter({ procedure: router.run, input, as: servicePrincipal() })),
        ).toBe(true);
      });
    }
  });
}

describe("creator grants", () => {
  const creator = gatePrincipal({ teamGrants: teamGrantTypes({ create: [widget.type] }) });

  test("open a create and a type-scoped utility, like the backend", async () => {
    for (const mode of ["create for a parent", "type"]) {
      const { contract, router } = build({ level: "manage", instanceAccess: MODES[mode]!.config });
      expect(
        await accepted(
          callRouter({
            procedure: router.run,
            input: { teamId: "team-1" },
            as: teamPrincipal({ creates: [widget.type] }),
          }),
        ),
      ).toBe(true);
      expect(evaluateGate({ gate: { procedure: contract.run }, principal: creator })).toBe(true);
    }
  });

  test("an editor of one object may not create another, and is not shown the way", async () => {
    const { contract, router } = build({
      level: "manage",
      instanceAccess: { by: "create", teamIdParam: "teamId", idField: "id" },
    });
    expect(
      await accepted(
        callRouter({
          procedure: router.run,
          input: { teamId: "team-1" },
          as: teamPrincipal({ grants: [{ objectType: widget.type, objectId: "w1", role: "editor" }] }),
        }),
      ),
    ).toBe(false);
    expect(
      evaluateGate({
        gate: { procedure: contract.run },
        principal: gatePrincipal({ teamGrants: teamGrantTypes({ manage: [widget.type] }) }),
      }),
    ).toBe(false);
  });

  test("reach the list page of their type, where the first object is created", () => {
    const { contract } = build({ level: "read", instanceAccess: { by: "listFilter" } });
    expect(evaluateGate({ gate: { procedure: contract.run }, principal: creator })).toBe(true);
  });
});
