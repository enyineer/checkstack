import { z } from "zod";
import { CAPABILITY_LEVELS } from "@checkstack/common";
import { ResourceIdSchema } from "@checkstack/common";
import { RoleBasePresetSchema, RoleKindSchema } from "./role-model";

// Wire schemas of the role / capability API. One definition for the UI and AI.

const CapabilityIdSchema = z.string().min(1).max(200);
const RuleIdSchema = z.string().min(1).max(300);

export const CapabilityLevelSchema = z.enum(CAPABILITY_LEVELS);

export const CapabilityCatalogEntrySchema = z.object({
  id: CapabilityIdSchema.describe("`<pluginId>.<key>`, e.g. `incident.respond`."),
  key: z.string(),
  pluginId: z.string(),
  title: z.string().describe("Short sentence-case name shown to admins."),
  description: z.string().describe("What holding it lets someone do."),
  level: CapabilityLevelSchema,
  requires: z
    .array(CapabilityIdSchema)
    .describe("Capabilities granted together with this one (direct requirements)."),
  publicSafe: z
    .boolean()
    .describe("Whether the Anonymous (guest) role may hold it."),
  scopedBy: z
    .object({ type: z.string(), via: z.string() })
    .optional()
    .describe("Parent object type that can also grant it (team ownership)."),
  ruleIds: z.array(RuleIdSchema).describe("The access rules it grants."),
});

export const CapabilityGroupSchema = z.object({
  pluginId: z
    .string()
    .describe("Plugin of the first capability. A group can hold several plugins: read `pluginId` of each capability."),
  title: z
    .string()
    .describe("Heading, unique in the catalog, e.g. `Script packages`. Capabilities of several plugins can share one."),
  capabilities: z.array(CapabilityCatalogEntrySchema),
});

export const PresetRoleCatalogEntrySchema = z.object({
  id: z.enum(["viewer", "responder", "editor", "admin"]),
  title: z.string(),
  description: z.string(),
  level: CapabilityLevelSchema,
  wildcard: z
    .boolean()
    .describe("True for Admin: it holds everything (the `*` rule), not a list."),
  capabilityIds: z
    .array(CapabilityIdSchema)
    .describe("Capabilities of the preset on THIS instance, `requires` included."),
});

export const GuestPresetSchema = z.object({
  id: z.string(),
  title: z.string(),
  description: z.string(),
  capabilityIds: z.array(CapabilityIdSchema),
  extraRules: z
    .array(RuleIdSchema)
    .describe("Access rules to set as `extraRules` of the Anonymous role together with the capabilities."),
});

export const CapabilityCatalogSchema = z.object({
  levels: z
    .array(CapabilityLevelSchema)
    .describe("The level ladder, lowest first: view, operate, edit, admin."),
  groups: z.array(CapabilityGroupSchema),
  presets: z.array(PresetRoleCatalogEntrySchema),
  guestPresets: z
    .array(GuestPresetSchema)
    .describe("Goals for the Anonymous role; applying one sets exactly its capabilities and its extra rules."),
});

export const RoleCapabilitiesSchema = z.object({
  added: z
    .array(CapabilityIdSchema)
    .describe("Granted on top of the base preset."),
  removed: z
    .array(CapabilityIdSchema)
    .describe("Taken away from the base preset."),
  effective: z
    .array(CapabilityIdSchema)
    .describe("Everything the role holds, `requires` included."),
});

/** Fields of a custom role's definition (create) - everything but the name has a default. */
export const CustomRoleFieldsSchema = z.object({
  basePreset: RoleBasePresetSchema.default("none").describe(
    "Preset to start from: none, viewer, responder or editor.",
  ),
  addedCapabilities: z
    .array(CapabilityIdSchema)
    .max(500)
    .default([])
    .describe("Capability ids from the capability catalog to grant on top of the base preset."),
  removedCapabilities: z
    .array(CapabilityIdSchema)
    .max(500)
    .default([])
    .describe("Capability ids of the base preset to take away."),
  extraRules: z
    .array(RuleIdSchema)
    .max(2000)
    .default([])
    .describe("Advanced: raw access rule ids from the access rule list kept next to the capabilities."),
});

export const RoleDraftIssueSchema = z.object({
  code: z.string(),
  path: z.string().describe("Where in the draft, e.g. `addedCapabilities.2`."),
  message: z.string(),
  fix: z.string().describe("How to correct it."),
});

export const RoleChangeDiffSchema = z.object({
  gainedCapabilities: z.array(CapabilityIdSchema),
  lostCapabilities: z.array(CapabilityIdSchema),
  gainedRules: z.array(RuleIdSchema),
  lostRules: z.array(RuleIdSchema),
  adminLevelGained: z
    .array(CapabilityIdSchema)
    .describe("Gained capabilities of the admin level: grant these deliberately."),
});

export const PreviewRoleChangeInputSchema = z.object({
  roleId: ResourceIdSchema.optional().describe(
    "The role to change, from the role list. Omit to preview creating a new custom role.",
  ),
  name: z.string().min(1).max(100).optional(),
  basePreset: RoleBasePresetSchema.optional(),
  addedCapabilities: z.array(CapabilityIdSchema).max(500).optional(),
  removedCapabilities: z.array(CapabilityIdSchema).max(500).optional(),
  extraRules: z.array(RuleIdSchema).max(2000).optional(),
});

export const PreviewRoleChangeOutputSchema = z.object({
  valid: z.boolean().describe("False when `issues` is not empty; nothing may be saved."),
  issues: z.array(RoleDraftIssueSchema),
  summary: z.string().describe("A readable one-paragraph summary of the change."),
  diff: RoleChangeDiffSchema,
  effectiveCapabilities: z
    .array(CapabilityIdSchema)
    .describe("What the role would hold after the change."),
  affected: z.object({
    users: z.number().describe("Users holding the role."),
    applications: z.number().describe("Applications holding the role."),
    guests: z
      .boolean()
      .describe("True for the Anonymous role: every unauthenticated visitor is affected."),
  }),
  warnings: z.array(z.string()),
});

export const RoleDtoSchema = z.object({
  id: ResourceIdSchema,
  name: z.string(),
  description: z.string().optional().nullable(),
  accessRules: z
    .array(z.string())
    .describe(
      "Every access rule the role grants (capabilities and extra rules combined). Admin lists every registered rule.",
    ),
  isSystem: z.boolean().optional(),
  isAssignable: z.boolean().optional(),
  kind: RoleKindSchema.describe(
    "`preset` is built-in and read-only, `anonymous` is the guest role, `custom` is editable.",
  ),
  basePreset: RoleBasePresetSchema.describe("The preset a custom role starts from."),
  capabilities: RoleCapabilitiesSchema,
  extraRules: z
    .array(z.string())
    .describe("Raw access rules held in addition to the capabilities (Advanced)."),
});

export type CapabilityCatalog = z.infer<typeof CapabilityCatalogSchema>;
export type CapabilityCatalogEntry = z.infer<typeof CapabilityCatalogEntrySchema>;
export type RoleDto = z.infer<typeof RoleDtoSchema>;
export type PreviewRoleChangeInput = z.infer<typeof PreviewRoleChangeInputSchema>;
export type PreviewRoleChangeOutput = z.infer<typeof PreviewRoleChangeOutputSchema>;
