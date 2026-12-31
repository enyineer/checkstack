import { describe, expect, it, mock } from "bun:test";
import type { SafeDatabase } from "@checkstack/backend-api";
import { createNoopAuthCache } from "./auth-cache";
import { seedDevPersonas } from "./dev-persona-seed";
import * as schema from "./schema";

interface Insert {
  table: unknown;
  values: unknown;
  conflict: "do-nothing" | "none";
}

/**
 * A recording stand-in for the auth database: `existingRoleHolders` are the
 * user ids that already have a `user_role` row, `insert` records every write.
 */
function createRecordingDatabase({
  existingRoleHolders = [],
}: {
  existingRoleHolders?: string[];
} = {}) {
  const inserts: Insert[] = [];
  const database = {
    select: () => ({
      from: () => ({
        where: async () => existingRoleHolders.map((userId) => ({ userId })),
      }),
    }),
    insert: (table: unknown) => ({
      values: (values: unknown) => {
        const plain = async () => {
          inserts.push({ table, values, conflict: "none" });
        };
        return {
          onConflictDoNothing: async () => {
            inserts.push({ table, values, conflict: "do-nothing" });
          },
          then: (resolve: () => void) => plain().then(resolve),
        };
      },
    }),
    transaction: async (callback: (tx: unknown) => Promise<void>) =>
      callback(database),
  } as unknown as SafeDatabase<typeof schema>;
  return { database, inserts };
}

describe("seedDevPersonas", () => {
  it("writes the persona users, roles, team and grants", async () => {
    const { database, inserts } = createRecordingDatabase();
    await seedDevPersonas({
      database,
      createCapableTypes: ["widgets.widget"],
      authCache: createNoopAuthCache(),
    });

    const byTable = (table: unknown) =>
      inserts.filter((insert) => insert.table === table);
    const users = byTable(schema.user)[0].values as Array<{
      id: string;
      emailVerified: boolean;
    }>;
    expect(users.map((u) => u.id)).toEqual(["dev-editor", "dev-viewer"]);
    expect(users.every((u) => u.emailVerified)).toBe(true);
    expect(byTable(schema.userRole).map((i) => i.values)).toEqual([
      [{ userId: "dev-editor", roleId: "viewer" }],
      [{ userId: "dev-viewer", roleId: "viewer" }],
    ]);
    expect(byTable(schema.team)[0].values).toEqual([
      expect.objectContaining({ id: "dev-team" }),
    ]);
    expect(byTable(schema.userTeam)[0].values).toEqual([
      { userId: "dev-editor", teamId: "dev-team" },
    ]);
    expect(byTable(schema.relationTuple)[0].values).toEqual([
      {
        objectType: "widgets.widget",
        objectId: "*",
        relation: "creator",
        subjectType: "team",
        subjectId: "dev-team",
      },
    ]);
  });

  it("is idempotent: every row written outside the role store is ON CONFLICT DO NOTHING", async () => {
    const { database, inserts } = createRecordingDatabase();
    await seedDevPersonas({
      database,
      createCapableTypes: ["widgets.widget"],
      authCache: createNoopAuthCache(),
    });
    const direct = inserts.filter((i) => i.table !== schema.userRole);
    expect(direct.length).toBeGreaterThan(0);
    expect(direct.every((i) => i.conflict === "do-nothing")).toBe(true);
  });

  it("leaves a persona that already has roles alone (author edits survive a restart)", async () => {
    const { database, inserts } = createRecordingDatabase({
      existingRoleHolders: ["dev-editor", "dev-viewer"],
    });
    await seedDevPersonas({
      database,
      createCapableTypes: [],
      authCache: createNoopAuthCache(),
    });
    expect(inserts.some((i) => i.table === schema.userRole)).toBe(false);
  });

  it("skips the grant insert when no resource type can be created", async () => {
    const { database, inserts } = createRecordingDatabase();
    await seedDevPersonas({
      database,
      createCapableTypes: [],
      authCache: createNoopAuthCache(),
    });
    expect(inserts.some((i) => i.table === schema.relationTuple)).toBe(false);
  });

  it("invalidates the cached roles of a persona whose role it grants", async () => {
    const { database } = createRecordingDatabase();
    const invalidateUserRoles = mock(async () => {});
    await seedDevPersonas({
      database,
      createCapableTypes: [],
      authCache: { ...createNoopAuthCache(), invalidateUserRoles },
    });
    expect(invalidateUserRoles).toHaveBeenCalledTimes(2);
  });
});
