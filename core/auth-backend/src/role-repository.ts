import { count, eq } from "drizzle-orm";
import type { ScopedQueryRunner } from "@checkstack/backend-api";
import type { RoleBasePreset } from "@checkstack/auth-common";
import * as schema from "./schema";
import { assembleStoredRoles, loadRoleGrantRows } from "./role-rules";

/** A role with its stored definition (name, description and the capability model fields). */
export interface RoleRecord {
  id: string;
  name: string;
  description: string | null;
  isSystem: boolean;
  basePreset: RoleBasePreset;
  /** Capabilities granted on top of the base preset. */
  added: string[];
  /** Capabilities of the base preset taken away. */
  removed: string[];
  /** Raw access rules held next to the capabilities. */
  extraRules: string[];
}

/** Read access to roles (writes go through `RoleMembershipStore`). A test seam for the roles service. */
export interface RoleRepository {
  listRoles(): Promise<RoleRecord[]>;
  getRole(args: { roleId: string }): Promise<RoleRecord | undefined>;
  /** Users and applications that hold the role. */
  countMembers(args: { roleId: string }): Promise<{ users: number; applications: number }>;
}

export function createRoleRepository({
  db,
}: {
  db: ScopedQueryRunner<typeof schema>;
}): RoleRepository {
  async function load({ roleId }: { roleId?: string }): Promise<RoleRecord[]> {
    const rows = await (roleId === undefined
      ? db.select().from(schema.role)
      : db.select().from(schema.role).where(eq(schema.role.id, roleId)));
    if (rows.length === 0) return [];
    const grants = await loadRoleGrantRows({
      runner: db,
      roleIds: rows.map((row) => row.id),
    });
    const stored = assembleStoredRoles({ roles: rows, ...grants });
    return rows.map((row) => {
      const definition = stored.get(row.id);
      return {
        id: row.id,
        name: row.name,
        description: row.description ?? null,
        isSystem: row.isSystem ?? false,
        basePreset: definition?.basePreset ?? "none",
        added: definition?.added ?? [],
        removed: definition?.removed ?? [],
        extraRules: definition?.extraRules ?? [],
      };
    });
  }

  return {
    listRoles: () => load({}),
    getRole: async ({ roleId }) => {
      const [record] = await load({ roleId });
      return record;
    },
    countMembers: async ({ roleId }) => {
      const [users] = await db
        .select({ value: count() })
        .from(schema.userRole)
        .where(eq(schema.userRole.roleId, roleId));
      const [applications] = await db
        .select({ value: count() })
        .from(schema.applicationRole)
        .where(eq(schema.applicationRole.roleId, roleId));
      return {
        users: Number(users?.value ?? 0),
        applications: Number(applications?.value ?? 0),
      };
    },
  };
}
