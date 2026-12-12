/**
 * Backslash-escape characters Teams treats as markdown inside a TextBlock, so a
 * system, title or field name cannot add emphasis, links or lists of its own.
 */
export function escapeTeamsMarkdown({ text }: { text: string }): string {
  return text.replaceAll(/([\\`*_{}[\]()#+\-.!|~<>])/g, String.raw`\$1`);
}
