/**
 * What `load-errors.guard.test.ts` looks for in a screen, shared with the guard
 * of the plugins the scaffolder writes (`scaffold-templates.guard.test.ts`).
 */

export function withoutComments({ source }: { source: string }): string {
  return source.replaceAll(/\/\*[\s\S]*?\*\//g, "").replaceAll(/^[ \t]*\/\/.*$/gm, "");
}

/** `extractErrorMessage`, or an error's message inside braces (rendered or in a template). */
export function printsRawText({ source }: { source: string }): boolean {
  if (source.includes("extractErrorMessage")) return true;
  return source
    .split("\n")
    .some((line) => /[eE]rror\.message\b/.test(line) && /\{[^{}]*[eE]rror\.message\b[^{}]*\}/.test(line));
}

/** A page shows the skeleton of what it becomes, not a spinner. */
export function loadsPageWithSpinner({ file, source }: { file: string; source: string }): boolean {
  return file.includes("/pages/") && /<LoadingSpinner\b/.test(source);
}
