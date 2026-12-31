import {
  legacyBareId,
  legacyGone,
  legacyOutput,
  legacyRename,
  withFields,
  withItemFields,
  type LegacyApi,
  type LegacyProcedure,
} from "@checkstack/backend-api";
import { z } from "zod";

/** Rule ids 1.0 merged or renamed (auth migration 0017 rewrites the stored ones). */
const RENAMED_RULES: Readonly<Record<string, string>> = {
  "auth.users.create.manage": "auth.users.manage",
  "auth.roles.create.manage": "auth.roles.manage",
  "auth.roles.update.manage": "auth.roles.manage",
  "auth.roles.delete.manage": "auth.roles.manage",
  "ai.skill-create.manage": "ai.skill.manage",
  "dependency.map.read": "dependency.dependency.read",
  "secrets.secret.use.manage": "secrets.secret-reference.operate",
  "notification.notification.send.manage": "notification.notification.operate",
  "gitops.secret.read": "secrets.secret.read",
  "gitops.secret.manage": "secrets.secret.manage",
};

const roleSchema = z.object({ accessRules: z.array(z.string()) }).loose();

/** 0.x roles were a flat list of access rules; those are a custom role's extra rules now. */
function flatRole({ to }: { to: string }): LegacyProcedure {
  return async ({ input, call }) => {
    const { accessRules, ...rest } = roleSchema.parse(input);
    await call({
      procedure: to,
      input: {
        ...rest,
        basePreset: "none",
        addedCapabilities: [],
        removedCapabilities: [],
        extraRules: [...new Set(accessRules.map((rule) => RENAMED_RULES[rule] ?? rule))],
      },
    });
  };
}

const saved = () => ({ success: true });

/** 0.x calls to the unversioned API path (see `LegacyApi` in backend-api). */
export const legacyApi: LegacyApi = {
  accessRules: legacyRename({ to: "getMyAccessRules" }),
  createRole: flatRole({ to: "createCustomRole" }),
  updateRole: flatRole({ to: "updateCustomRole" }),
  deleteRole: legacyBareId({ to: "deleteRole" }),
  deleteUser: legacyBareId({ to: "deleteUser" }),
  deleteTeam: legacyBareId({ to: "deleteTeam" }),
  deleteApplication: legacyBareId({ to: "deleteApplication" }),
  regenerateApplicationSecret: legacyBareId({ to: "regenerateApplicationSecret" }),
  getRegistrationSchema: legacyGone({
    message:
      "auth.getRegistrationSchema was removed in Checkstack 1.0: the only registration setting is { allowRegistration: boolean }. Read it with getRegistrationSettings and change it with setRegistrationStatus.",
  }),
  setRegistrationStatus: legacyOutput({ to: "setRegistrationStatus", add: withFields(saved) }),
  setMcpOAuthSettings: legacyOutput({ to: "setMcpOAuthSettings", add: withFields(saved) }),
  getStrategies: legacyOutput({
    to: "getStrategies",
    add: withItemFields(({ label }) => ({ displayName: label })),
  }),
  getEnabledStrategies: legacyOutput({
    to: "getEnabledStrategies",
    add: withItemFields(({ id, label, kind }) => ({
      displayName: label,
      type: kind === "local-credential" ? "credential" : kind === "oauth" ? "social" : id,
    })),
  }),
};
