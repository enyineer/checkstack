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
}): TemplateCategory[] {
  const byCategory = new Map<string, AutomationTemplateInfo[]>();
  for (const template of templates) {
    const list = byCategory.get(template.category) ?? [];
    list.push(template);
    byCategory.set(template.category, list);
  }
  return [...byCategory.entries()];
}

/** One category of the gallery with its templates. */
export type TemplateCategory = [category: string, templates: AutomationTemplateInfo[]];

/**
 * The rows of the gallery. A category with several templates has a grid of its
 * own. Categories with one template share a grid, each under its own heading:
 * alone in a row, one card leaves two thirds of it empty. The shared grid takes
 * the place of the first of them, so ready-to-use templates still lead.
 */
export function templateGalleryRows({
  categories,
}: {
  categories: readonly TemplateCategory[];
}): TemplateCategory[][] {
  const rows: TemplateCategory[][] = [];
  let shared: TemplateCategory[] | undefined;
  for (const category of categories) {
    if (category[1].length > 1) {
      rows.push([category]);
    } else if (shared) {
      shared.push(category);
    } else {
      shared = [category];
      rows.push(shared);
    }
  }
  return rows;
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
