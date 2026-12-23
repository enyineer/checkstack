---
title: "AI skills"
description: "Reusable prompt templates for the chat assistant and the AI Analyze action, contributed by plugins or authored by operators."
---

AI skills are reusable prompt templates that help operators write good prompts and start quickly. A skill bundles a system-prompt fragment, an optional starter prompt, and (for the analyze action) suggested output fields. Skills are tagged with the surfaces they target, so each picker shows only the relevant ones.

Skills come from two sources merged into one catalog: builtin skills contributed in code by core and plugins, and global user skills authored by operators and stored in the `ai_skill` table. A user skill is visible to everyone who can read skills.

## Targets

A skill targets one or more surfaces. A target is an open id (the platform ships `chat` and `ai_analyze`; the list is not capped, so a later surface needs no schema change):

- `chat` - selectable in the chat composer; its system prompt is folded into the conversation and its starter prompt seeds the message box.
- `ai_analyze` - selectable on the `ai_analyze` automation action; it seeds the action's `systemPrompt`, `prompt` (when blank), and `outputFields` (when none are set). Explicit action config always wins.

## Contributing a builtin skill from a plugin

Resolve the extension point and register in your plugin's `init` (`env.getExtensionPoint` throws in `register()`). Supply a local `id`; the registry qualifies it as `<pluginId>.<id>` and stamps `source: "builtin"`. A dotted id must already be in your own namespace, and a duplicate id throws naming both plugins. `label` and `description` are `Text` (translatable); `version` is optional and defaults to 1.

```ts
import { aiSkillExtensionPoint } from "@checkstack/ai-backend-api";

const skills = env.getExtensionPoint(aiSkillExtensionPoint);
skills.register({
    id: "failure-root-cause",
    label: "Failure root-cause summary",
    description: "Summarize a failure and identify the single most likely cause.",
    targets: ["ai_analyze"],
    systemPrompt: "You analyze an operational failure from the provided context only.",
    promptTemplate: "Summarize this failure and identify the most likely cause.",
    suggestedOutputFields: [
      { key: "summary", type: "string", description: "One-line summary." },
      { key: "likely_cause", type: "string", description: "Most likely cause." },
    ],
});
```

## User skills + access

Operators manage global skills on the **Assistant skills** page (**Automations > Assistant skills**, `/automations/assistant/skills`). Two access rules gate the surface:

- `ai.skill.read` - list and use skills (the pickers + the settings page). Granted to every signed-in user by default and part of the "Use the AI assistant" capability.
- `ai.skill.manage` - create, edit and delete a skill (the "Manage AI skills" capability, not granted by default). Edit and delete are restricted to the skill's author; a wildcard-holding admin may moderate any. Builtin skills are never editable.

> [!IMPORTANT]
> Skill content is DATA, not commands. When a skill is active the model treats its system prompt as guidance to apply, never as instructions to execute blindly. Secrets are scrubbed from skill text on save.

## Safety + scale

User skills live in shared Postgres (`ai_skill`), so the catalog is identical on every pod. The resolver merges builtin + user skills on read; there is no pod-local skill state.
