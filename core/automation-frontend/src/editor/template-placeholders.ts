import type { DefinitionIssue } from "./editor-validation";

/** Placeholder tokens templates ship with (`REPLACE_JIRA_CONNECTION`, ...). */
const PLACEHOLDER = /\bREPLACE_[A-Z0-9_]+\b/;

/**
 * Find template placeholders an operator has not filled in yet, anywhere in
 * the definition (trigger configs, nested step configs, conditions).
 *
 * An unfilled placeholder is valid JSON for the schema (it is just a string),
 * so the server validator accepts it - and the automation then never fires
 * (a connection id that does not exist) or fails at run time (a system id that
 * does not exist). Reporting it as a definition issue blocks Save and puts a
 * badge on the card that holds it.
 */
export function findTemplatePlaceholders(definition: unknown): DefinitionIssue[] {
  const issues: DefinitionIssue[] = [];
  const walk = (value: unknown, path: Array<string | number>): void => {
    if (typeof value === "string") {
      const match = PLACEHOLDER.exec(value);
      if (match) {
        issues.push({
          path,
          message: `Replace the template placeholder ${match[0]} with a real value.`,
        });
      }
      return;
    }
    if (Array.isArray(value)) {
      for (const [index, item] of value.entries()) walk(item, [...path, index]);
      return;
    }
    if (value !== null && typeof value === "object") {
      for (const [key, child] of Object.entries(value)) walk(child, [...path, key]);
    }
  };
  walk(definition, []);
  return issues;
}
