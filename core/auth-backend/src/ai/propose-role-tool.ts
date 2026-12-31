import { z } from "zod";
import { whenInput, unknownName } from "@checkstack/common";
import {
  AuthApi,
  RoleBasePresetSchema,
  authAccess,
  type PreviewRoleChangeOutput } from "@checkstack/auth-common";
import type { AiFieldDiff, AiProposalPreview } from "@checkstack/ai-common";
import { ToolValidationError, type RegisteredAiTool } from "@checkstack/ai-backend-api";

/**
 * Input of `auth.proposeRole`: a role draft. With `roleId` it edits that custom
 * role (fields left out keep their value; the lists you send replace the
 * current lists); without it, it creates a custom role.
 */
export const ProposeRoleInputSchema = z.object({
  roleId: z
    .string()
    .min(1)
    .optional()
    .describe(
      "Edit this role (from the role list; custom roles and the Anonymous role only). Omit to create a new custom role.",
    ),
  name: z.string().min(1).max(100).optional().describe("Role name; required for a new role."),
  description: z.string().max(500).optional().describe("What the role is for."),
  basePreset: RoleBasePresetSchema.optional().describe(
    "Start from none, viewer, responder or editor. Add and remove capabilities on top of it.",
  ),
  addedCapabilities: z
    .array(z.string().min(1).max(200))
    .max(500)
    .optional()
    .describe("Capability ids to add on top of the base preset (from the capability catalog)."),
  removedCapabilities: z
    .array(z.string().min(1).max(200))
    .max(500)
    .optional()
    .describe("Capability ids of the base preset to take away."),
  extraRules: z
    .array(z.string().min(1).max(300))
    .max(2000)
    .optional()
    .describe("Raw access rule ids (rarely needed; prefer capabilities)."),
});
export type ProposeRoleInput = z.infer<typeof ProposeRoleInputSchema>;

function draftError({ preview }: { preview: PreviewRoleChangeOutput }): ToolValidationError {
  return new ToolValidationError({
    message: `The role draft is invalid. Fix these and propose again:\n${preview.issues
      .map((issue) => `- ${issue.path}: ${issue.message} ${issue.fix}`)
      .join("\n")}`,
    issues: preview.issues.map((issue) => ({
      path: [issue.path],
      message: `${issue.message} ${issue.fix}`,
    })),
  });
}

/**
 * `auth.proposeRole` - create or edit a custom role. The dry run reuses
 * `auth.previewRoleChange` (the same validation the Roles page enforces) and
 * returns a readable summary plus a before -> after diff of the capabilities, so
 * the user confirms it on a card. Apply runs `createCustomRole` /
 * `updateCustomRole` as the user: escalation protection (grant only what you
 * hold) applies unchanged.
 */
export function createProposeRoleTool(): RegisteredAiTool<ProposeRoleInput, { id: string }> {
  return {
    id: "auth.proposeRole",
    label: "Propose a role",
    description:
      "Create a custom role, or edit one (pass roleId), from a drafted set of capabilities. First read {{tool:auth.getCapabilities}} for the capabilities, presets and guest presets on this instance, and {{tool:auth.getRoles}} for existing roles (never invent capability ids). The draft is validated (known capabilities and rules, removals that a kept capability still requires, guest-safe capabilities for the Anonymous role) and an invalid draft is rejected with every problem listed. The preview shows the capabilities gained and lost and how many users are affected. You can only grant capabilities you hold yourself.",
    effect: "mutate",
    // An edit can take access away; a new role gives nobody anything yet.
    destructiveWhen: whenInput({
      schema: ProposeRoleInputSchema.pick({ roleId: true }),
      is: ({ roleId }) => roleId !== undefined,
    }),
    input: ProposeRoleInputSchema,
    requiredAccessRules: [authAccess.roles.manage.qualifiedId],
    async dryRun({ input, rpcClient }): Promise<AiProposalPreview<ProposeRoleInput>> {
      if (!input.roleId && !input.name) {
        throw new ToolValidationError({
          message: "A new role needs a name.",
          issues: [{ path: ["name"], message: "A new role needs a name." }],
        });
      }
      const client = rpcClient.forPlugin(AuthApi);
      const preview = await client.previewRoleChange({
        roleId: input.roleId,
        name: input.name,
        basePreset: input.basePreset,
        addedCapabilities: input.addedCapabilities,
        removedCapabilities: input.removedCapabilities,
        extraRules: input.extraRules,
      });
      if (!preview.valid) throw draftError({ preview });

      // Named as on the Roles page; without the catalog the id is still true.
      const catalog = await client.getCapabilities().catch(() => {});
      const titles = new Map(
        (catalog?.groups ?? []).flatMap((group) =>
          group.capabilities.map((entry) => [entry.id, `${group.title} > ${entry.title}`] as const),
        ),
      );
      const labelOf = (id: string) => titles.get(id) ?? unknownName({ thing: "permission" });
      const diff: AiFieldDiff[] = [
        ...preview.diff.gainedCapabilities.map((id) => ({
          path: `capabilities.${id}`,
          label: labelOf(id),
          before: "Not allowed",
          after: "Allowed",
        })),
        ...preview.diff.lostCapabilities.map((id) => ({
          path: `capabilities.${id}`,
          label: labelOf(id),
          before: "Allowed",
          after: "Not allowed",
        })),
      ];
      const warningText =
        preview.warnings.length > 0 ? ` Warnings: ${preview.warnings.join(" ")}` : "";
      return {
        summary: `${preview.summary}${warningText}`,
        payload: input,
        diff: input.roleId ? diff : undefined,
      };
    },
    async execute({ input, rpcClient }) {
      // Only reached via apply. The contract procedures re-validate the input
      // and enforce escalation protection as the user.
      const client = rpcClient.forPlugin(AuthApi);
      const { roleId, name, ...fields } = input;
      if (roleId) {
        await client.updateCustomRole({ id: roleId, name, ...fields });
        return { id: roleId };
      }
      return client.createCustomRole({
        name: name ?? "Untitled role",
        description: fields.description,
        basePreset: fields.basePreset ?? "none",
        addedCapabilities: fields.addedCapabilities ?? [],
        removedCapabilities: fields.removedCapabilities ?? [],
        extraRules: fields.extraRules ?? [],
      });
    },
  };
}
