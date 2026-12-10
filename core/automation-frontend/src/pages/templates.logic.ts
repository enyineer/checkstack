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

/** "Needs: Jira connection, AI connection", or undefined when nothing is needed. */
export function needsLabel({
  template,
}: {
  template: Pick<AutomationTemplateInfo, "requirements">;
}): string | undefined {
  if (template.requirements.length === 0) return undefined;
  return `Needs: ${template.requirements.map((r) => r.label).join(", ")}`;
}
