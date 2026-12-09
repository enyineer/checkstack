/**
 * Static audit of `<Tip>` / `<TipBanner>` usages: every tip must say who it is
 * for (`gate`). A tip that suggests an action ("add a system", "connect a
 * channel") shown to someone who may not do it is the bug this prevents, so a
 * tip either carries a contract-derived gate or an explicit `{ open: reason }`.
 */

export interface TipGateFinding {
  file: string;
  line: number;
  tag: "Tip" | "TipBanner";
  problem: "missing-gate" | "open-without-reason";
}

/** The text of an opening tag starting at `start`, brace and quote aware. */
function readOpeningTag({
  source,
  start,
}: {
  source: string;
  start: number;
}): string {
  let depth = 0;
  let quote: string | undefined;
  for (let index = start; index < source.length; index++) {
    const char = source[index];
    if (quote) {
      if (char === quote && source[index - 1] !== "\\") quote = undefined;
      continue;
    }
    switch (char) {
      case '"':
      case "'":
      case "`": {
        quote = char;
        break;
      }
      case "{": {
        depth++;
        break;
      }
      case "}": {
        depth--;
        break;
      }
      case ">": {
        if (depth === 0) return source.slice(start, index + 1);
        break;
      }
    }
  }
  return source.slice(start);
}

/** Props at the top level of the tag (not nested inside `{...}`). */
function topLevelText({ tag }: { tag: string }): string {
  let depth = 0;
  let out = "";
  for (const char of tag) {
    if (char === "{") {
      depth++;
      out += depth === 1 ? "{" : "";
    } else if (char === "}") {
      depth--;
      out += depth === 0 ? "}" : "";
    } else if (depth <= 1) {
      out += char;
    }
  }
  return out;
}

export function findUngatedTips({
  file,
  source,
}: {
  file: string;
  source: string;
}): TipGateFinding[] {
  const findings: TipGateFinding[] = [];
  const pattern = /<(TipBanner|Tip)(?=[\s/>])/g;
  for (const match of source.matchAll(pattern)) {
    const start = match.index;
    const tag = match[1] as "Tip" | "TipBanner";
    const text = readOpeningTag({ source, start });
    const line = source.slice(0, start).split("\n").length;
    if (!/\sgate=\{/.test(topLevelText({ tag: text }))) {
      findings.push({ file, line, tag, problem: "missing-gate" });
      continue;
    }
    const open = /\bopen:\s*(["'`])([^"'`]*)\1/.exec(text);
    if (/\bopen:/.test(text) && (!open || open[2].trim().length < 10)) {
      findings.push({ file, line, tag, problem: "open-without-reason" });
    }
  }
  return findings;
}
