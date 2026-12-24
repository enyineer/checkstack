import type { AutomationTemplateInfo } from "@checkstack/automation-common";

/**
 * Group the gallery's templates by category. The server serves ready-to-use
 * templates first; grouping keeps that order, so a category with a ready
 * template comes before one whose templates all need setup, and ready cards
 * lead within each category.
 */
export function groupTemplatesByCategory({
  templates,
}: {
  templates: AutomationTemplateInfo[];
}): Array<[category: string, templates: AutomationTemplateInfo[]]> {
  const byCategory = new Map<string, AutomationTemplateInfo[]>();
  for (const template of templates) {
    const list = byCategory.get(template.category) ?? [];
    list.push(template);
    byCategory.set(template.category, list);
  }
  return [...byCategory.entries()];
}

/** "a Jira connection, an AI connection and a Slack connection" */
function listed(labels: readonly string[]): string {
  return new Intl.ListFormat("en", { style: "long", type: "conjunction" }).format(labels);
}

/** "a" or "an" before a label, by its first letter. */
function withArticle(label: string): string {
  return `${/^[aeiou]/i.test(label) ? "an" : "a"} ${label}`;
}

/**
 * What a template relies on here, in the words of its state: "Uses your Jira
 * connection" when all of it is set up, "Needs a Jira connection" for what is
 * still missing. Undefined when the template relies on nothing.
 */
export function needsLabel({
  template,
}: {
  template: Pick<AutomationTemplateInfo, "requirements">;
}): string | undefined {
  const missing = template.requirements.filter((r) => !r.satisfied);
  if (missing.length > 0) {
    return `Needs ${listed(missing.map((r) => withArticle(r.label)))}`;
  }
  if (template.requirements.length === 0) return undefined;
  return `Uses your ${listed(template.requirements.map((r) => r.label))}`;
}
