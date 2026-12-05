import type { AiSkill } from "@checkstack/ai-common";

/** An MCP prompt argument (spec `PromptArgument`). */
export interface McpPromptArgument {
  name: string;
  description: string;
  required: boolean;
}

/** One entry of a `prompts/list` response. */
export interface McpPromptDescriptor {
  name: string;
  title: string;
  description: string;
  arguments: McpPromptArgument[];
}

/** The fallback argument for a skill that declares no placeholders of its own. */
const TASK_ARGUMENT = "task";

/** `{{name}}`, but not the `{{tool:...}}` references the prompt layer resolves. */
const PLACEHOLDER = /\{\{\s*([A-Za-z_][\w-]*)\s*\}\}/g;

function skillTexts({ skill }: { skill: AiSkill }): string[] {
  return [skill.systemPrompt, skill.promptTemplate].filter(
    (text): text is string => text !== undefined && text.length > 0,
  );
}

/**
 * The arguments a skill takes, derived from its own definition: every
 * `{{placeholder}}` in its prompt texts is a required argument. A skill without
 * placeholders takes one optional free-text `task`.
 */
export function deriveSkillArguments({
  skill,
}: {
  skill: AiSkill;
}): McpPromptArgument[] {
  const names = new Set<string>();
  for (const text of skillTexts({ skill })) {
    for (const match of text.matchAll(PLACEHOLDER)) names.add(match[1]);
  }
  if (names.size === 0) {
    return [
      {
        name: TASK_ARGUMENT,
        description: "What you want to use this skill for.",
        required: false,
      },
    ];
  }
  return [...names].map((name) => ({
    name,
    description: `Value for {{${name}}} in the skill.`,
    required: true,
  }));
}

export function describeSkillPrompt({
  skill,
}: {
  skill: AiSkill;
}): McpPromptDescriptor {
  return {
    name: skill.id,
    title: skill.name,
    description: skill.description,
    arguments: deriveSkillArguments({ skill }),
  };
}

/**
 * The prompt text for a skill: its instructions, then its starter prompt, with
 * the supplied arguments substituted. Returns the names of any required
 * arguments that were not supplied.
 */
export function renderSkillPrompt({
  skill,
  args,
}: {
  skill: AiSkill;
  args: Record<string, string>;
}): { text: string; missing: string[] } {
  const declared = deriveSkillArguments({ skill });
  const missing = declared
    .filter((argument) => argument.required && !(argument.name in args))
    .map((argument) => argument.name);
  const body = skillTexts({ skill })
    .map((text) =>
      text.replaceAll(PLACEHOLDER, (match, name: string) => args[name] ?? match),
    )
    .join("\n\n");
  const task = args[TASK_ARGUMENT];
  const usesTask = declared.length === 1 && declared[0].name === TASK_ARGUMENT;
  const text =
    usesTask && task ? `${body}\n\nTask: ${task}`.trim() : body.trim();
  return { text, missing };
}
