import { z } from "zod";
import { lucideIconSchema, resolveText, type Text, declaringPluginId } from "@checkstack/common";
import { AutomationDefinitionSchema } from "./schemas";

/**
 * A curated, ready-to-use **example automation** an operator can start from
 * when creating a new automation, instead of facing a blank editor.
 *
 * A template IS a validated {@link AutomationDefinitionSchema} plus a little
 * presentation metadata: selecting one in the picker seeds the editor (the
 * operator still chooses a `runAs` service account and saves it themselves -
 * a template is never auto-created).
 *
 * Templates are contributed by the plugin that OWNS them through the
 * `automationTemplateExtensionPoint` (same pattern as actions / triggers /
 * artifact types); define one with {@link defineAutomationTemplate}. Because
 * each `definition` references concrete action, trigger and artifact ids, the
 * backend validates every registered template against the LIVE registries at
 * startup, so a template can never silently drift when a contributed
 * action/trigger/artifact interface changes - the mismatch surfaces loudly at
 * boot rather than when an operator picks it.
 */
export const AutomationTemplateSchema = z.object({
  /** Stable, unique id (qualified with the contributing plugin id). */
  id: z.string().min(1),
  /** Short operator-facing name shown on the card. */
  name: z.string().min(1).max(120),
  /** One- or two-sentence summary of what the automation does. */
  description: z.string().min(1).max(500),
  /** Grouping label for the picker gallery (e.g. "Incident response"). */
  category: z.string().min(1).max(80),
  /** Optional lucide icon name for the card (falls back to a default). */
  // closed-icon: a template is a shipped automation preset, not a registry entry.
  icon: lucideIconSchema.optional(),
  /** Id of the plugin that contributed the template (attribution badge). */
  ownerPluginId: z.string().min(1),
  /**
   * Fully-qualified ids this template was served under before (e.g. when it
   * moved to another plugin). A `?template=<id>` link naming a legacy id
   * still opens it. Never reuse a legacy id for a different template.
   */
  legacyIds: z.array(z.string().min(1).max(200)).max(10).optional(),
  /** The seedable automation definition. */
  definition: AutomationDefinitionSchema,
});

export type AutomationTemplate = z.infer<typeof AutomationTemplateSchema>;

/**
 * What a plugin passes to `register`. It supplies the local `id`; the extension
 * point qualifies it and stamps the owner. Schema defaults of the definition
 * (`enabled`, `continue_on_error`, `conditions`, `mode`, ...) may be left out.
 */
export type AutomationTemplateInput = Omit<
  z.input<typeof AutomationTemplateSchema>,
  "ownerPluginId" | "name" | "description"
> & {
  /** Short name shown on the card. */
  label: Text;
  /** One or two sentences on what the automation does. */
  description: Text;
};

function templateFields({
  template: { label, description, ...template },
  ownerPluginId,
}: {
  template: AutomationTemplateInput;
  ownerPluginId: string;
}): z.input<typeof AutomationTemplateSchema> {
  return {
    ...template,
    name: resolveText(label),
    description: resolveText(description),
    ownerPluginId,
  };
}

/**
 * The template people pick, built from what a plugin registered: the texts
 * resolved and the schema defaults applied. The served template carries the
 * label as `name`, like the automation it creates.
 */
export function toAutomationTemplate(args: {
  template: AutomationTemplateInput;
  ownerPluginId: string;
}): AutomationTemplate {
  return AutomationTemplateSchema.parse(templateFields(args));
}

/**
 * Define an automation template a plugin contributes through
 * `automationTemplateExtensionPoint`. Parses the template at module load, so a
 * structurally broken template (bad id, unknown icon, a `{{ }}`-wrapped
 * condition, a missing field) fails the contributing plugin's own tests and
 * boot with the template id in the message, instead of silently vanishing.
 *
 * Reference ids through the definitions the plugin owns
 * (`` `${pluginMetadata.pluginId}.${systemDegradedTrigger.id}` ``) or
 * {@link qualifiedCapabilityId}, so a renamed trigger or action is a compile
 * error rather than a withheld template.
 */
export function defineAutomationTemplate(
  template: AutomationTemplateInput,
): AutomationTemplateInput {
  const parsed = AutomationTemplateSchema.safeParse(
    templateFields({ template, ownerPluginId: "template" }),
  );
  if (!parsed.success) {
    throw new Error(
      `Automation template "${template.id}" is invalid: ${parsed.error.issues
        .map((issue) => `${issue.path.join(".").replace(/^name$/, "label")}: ${issue.message}`)
        .join("; ")}`,
    );
  }
  return template;
}

/**
 * The fully-qualified id (`<pluginId>.<localId>`) of a trigger or action, as a
 * template's `event` / `action` field names it. Pass the owning plugin's
 * metadata and the definition (or its local id), so the id follows a rename.
 */
export function qualifiedCapabilityId({
  pluginMetadata,
  id,
}: {
  pluginMetadata: { pluginId: string };
  id: string;
}): string {
  const pluginId = declaringPluginId({
    plugin: pluginMetadata,
    argument: "pluginMetadata",
    what: "qualifiedCapabilityId",
    args: { id },
  });
  return `${pluginId}.${id}`;
}

/**
 * The template an id names: its current id, or an id it was served under
 * before it moved to another plugin (`legacyIds`), so an old
 * `?template=<id>` link keeps opening it.
 */
export function findAutomationTemplate<
  T extends { id: string; legacyIds?: string[] },
>({ templates, id }: { templates: T[]; id: string }): T | undefined {
  return (
    templates.find((t) => t.id === id) ??
    templates.find((t) => t.legacyIds?.includes(id) ?? false)
  );
}

// ─── Requirements ("Needs: ...") ───────────────────────────────────────

/**
 * Kinds of thing a template can need beyond the capabilities themselves.
 *
 * - `connection`: an integration connection of a provider (a Jira site, an AI
 *   provider, a Teams webhook). Derived from every action / trigger in the
 *   definition that declares a `connectionProviderId`.
 */
export const AutomationTemplateRequirementKindSchema = z.enum(["connection"]);

export type AutomationTemplateRequirementKind = z.infer<
  typeof AutomationTemplateRequirementKindSchema
>;

/**
 * One prerequisite of a template on THIS instance, derived from the
 * definition (never hand-written by the contributor) and checked live.
 */
export const AutomationTemplateRequirementSchema = z.object({
  kind: AutomationTemplateRequirementKindSchema,
  /** What is needed, e.g. the qualified provider id `integration-jira.jira`. */
  id: z.string().min(1),
  /** Operator-facing label, e.g. "Jira connection". */
  label: z.string().min(1),
  /** True when this instance already has it (e.g. a connection exists). */
  satisfied: z.boolean(),
  /**
   * Where to set it up: an app path resolved from the owning plugin's route
   * (`resolveRoute`), never hand-written.
   */
  setupPath: z.string().optional(),
});

export type AutomationTemplateRequirement = z.infer<
  typeof AutomationTemplateRequirementSchema
>;

/**
 * A template as the gallery and the AI agent receive it: the template plus
 * its derived requirements and whether all of them are met.
 */
export const AutomationTemplateInfoSchema = AutomationTemplateSchema.extend({
  requirements: z.array(AutomationTemplateRequirementSchema),
  /** True when every requirement is satisfied on this instance. */
  ready: z.boolean(),
});

export type AutomationTemplateInfo = z.infer<
  typeof AutomationTemplateInfoSchema
>;
