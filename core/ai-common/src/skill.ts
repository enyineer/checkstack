import { z } from "zod";
import type { Text } from "@checkstack/common";
import {
  ResourceIdSchema,
  partialUpdate,
} from "@checkstack/common";

/**
 * AI "skills" - reusable prompt templates that help operators write good
 * prompts and start quickly. A skill carries a system-prompt fragment plus an
 * optional starter prompt and (for the analyze action) suggested output fields.
 *
 * Two sources feed one catalogue:
 *   - **builtin**: contributed in code by core / plugins via the
 *     `aiSkillExtensionPoint` (read-only).
 *   - **user**: authored by an operator and stored in the `ai_skill` table -
 *     GLOBAL (visible to every user who can read skills), editable by its
 *     author.
 *
 * Each skill is tagged with the SURFACES it targets so a picker shows only
 * relevant skills (a chat picker hides analyze-only skills, and vice versa).
 */

/** The chat skill picker surface. */
export const AI_SKILL_TARGET_CHAT = "chat";
/** The `ai_analyze` automation action surface. */
export const AI_SKILL_TARGET_AI_ANALYZE = "ai_analyze";

/**
 * The surfaces a skill can target, as an OPEN id: the two surfaces above ship
 * with the platform, and a later surface needs no schema change (the target
 * list used to be a two-member enum capped at two entries, so a third surface
 * broke every stored and contributed skill).
 */
export const AiSkillTargetSchema = z.string().min(1).max(100);
export type AiSkillTarget = z.infer<typeof AiSkillTargetSchema>;

/**
 * A suggested output field for the `ai_analyze` action. Mirrors that action's
 * own output-field shape; kept local so ai-common carries no dependency on
 * automation-backend.
 */
export const AiSkillOutputFieldSchema = z.object({
  key: z.string().min(1).max(100),
  type: z.enum(["string", "number", "boolean", "enum"]),
  description: z.string().min(1).max(500),
  options: z.array(z.string().max(200)).max(50).optional(),
});
export type AiSkillOutputField = z.infer<typeof AiSkillOutputFieldSchema>;

/** Where a skill came from. */
export const AiSkillSourceSchema = z.enum(["builtin", "user"]);

export const AiSkillSchema = z.object({
  /** Stable id. Builtins are qualified `${pluginId}.${localId}`; user skills are a uuid. */
  id: z.string(),
  name: z.string().min(1).max(120).describe("Short skill name."),
  description: z
    .string()
    .min(1)
    .max(500)
    .describe("What the skill does, shown in the skill picker."),
  /** Surfaces this skill applies to. At least one. */
  targets: z
    .array(AiSkillTargetSchema)
    .min(1)
    .max(20)
    .describe("Surfaces the skill applies to (chat, ai_analyze, ...)."),
  /**
   * Version of the skill definition (the prompt contract). Contributed skills
   * bump it when their prompt changes meaning; absent means 1.
   */
  version: z.number().int().min(1).optional(),
  /** Instruction fragment folded into the system prompt when the skill is active. */
  systemPrompt: z
    .string()
    .max(8000)
    .optional()
    .describe("Instructions folded into the system prompt when the skill is active."),
  /** Starter prompt seeded into the composer / analyze prompt. */
  promptTemplate: z
    .string()
    .max(8000)
    .optional()
    .describe("Starter prompt placed in the composer."),
  /** Suggested `ai_analyze` output fields (used only when targeting ai_analyze). */
  suggestedOutputFields: z
    .array(AiSkillOutputFieldSchema)
    .max(20)
    .optional()
    .describe("Suggested ai_analyze output fields."),
  tags: z
    .array(z.string().min(1).max(50))
    .max(20)
    .optional()
    .describe("Free-form tags used to find the skill."),
  source: AiSkillSourceSchema,
  /** Creator principal id for `user` skills (attribution + edit/delete authority). */
  ownerId: z.string().nullable().optional(),
  /** Contributing plugin id for `builtin` skills. */
  pluginId: z.string().optional(),
  createdAt: z.coerce.date().optional(),
  updatedAt: z.coerce.date().optional(),
});
export type AiSkill = z.infer<typeof AiSkillSchema>;

/**
 * What a plugin passes to `aiSkillExtensionPoint`. The `source`/`pluginId` are stamped
 * by the extension point; the contributor supplies an unqualified `id`.
 */
export const AiSkillDefinitionInputSchema = AiSkillSchema.omit({
  source: true,
  ownerId: true,
  pluginId: true,
  createdAt: true,
  updatedAt: true,
  name: true,
  description: true,
});
/**
 * A contributed skill. `label` and `description` are {@link Text} (translatable);
 * the registry resolves them to the plain strings the skill picker shows, and
 * the skill it lists carries the label as `name`, like a skill a person wrote.
 */
export type AiSkillDefinitionInput = z.input<
  typeof AiSkillDefinitionInputSchema
> & {
  label: Text;
  description: Text;
};

/** RPC input to create a global user skill (server stamps id/source/owner). */
export const CreateSkillInputSchema = AiSkillSchema.pick({
  name: true,
  description: true,
  targets: true,
  systemPrompt: true,
  promptTemplate: true,
  suggestedOutputFields: true,
  tags: true,
});
export type CreateSkillInput = z.infer<typeof CreateSkillInputSchema>;

/** RPC input to update an existing user skill. Only the author may apply it. */
export const UpdateSkillInputSchema = partialUpdate(CreateSkillInputSchema).extend({
  id: ResourceIdSchema.describe("Id of the skill to update."),
});
export type UpdateSkillInput = z.infer<typeof UpdateSkillInputSchema>;
