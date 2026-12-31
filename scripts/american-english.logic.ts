/** Matcher behind the repo-wide American English copy guard (american-english-copy.test.ts). */
export const BRITISH =
  /\b(colou?rs?(?<=colour|colours)|coloured|colouring|behaviours?|favour\w*|organis(?:e|es|ed|ing|ation|ations)|centres?|centred|dialled|dialling|licence[sd]?|recognis(?:e|es|ed|ing|ation)|catalogues?|customis(?:e|es|ed|ing|ation)|initialis(?:e|es|ed|ing|ation)|summaris(?:e|es|ed|ing)|analyse[sd]?|analysing|Cancelled|Cancelling|cancelled|cancelling|labelled|labelling|modelled|modelling|neighbours?|honour\w*|normalis(?:e|es|ed|ing|ation)|serialis(?:e|es|ed|ing|ation)|sanitis(?:e|es|ed|ing)|maximis(?:e|es|ed|ing)|minimis(?:e|es|ed|ing)|prioritis(?:e|es|ed|ing)|emphasis(?:e|es|ed)|synchronis(?:e|es|ed|ing)|authoris(?:e|es|ed|ing|ation)|utilis(?:e|es|ed|ing)|visualis(?:e|es|ed|ing|ation)|localis(?:e|es|ed|ing|ation)|apologis(?:e|es|ed)|standardis(?:e|es|ed)|artefacts?|programmes?|judgement|whilst|amongst|grey)\b/;

/** The string literals and JSX text of a source file, with comments dropped. */
export function copyOf({ source }: { source: string }): string[] {
  const code = source.replaceAll(/\/\*[\s\S]*?\*\//g, "").replaceAll(/^[ \t]*\/\/.*$/gm, "");
  const found: string[] = [];
  for (const match of code.matchAll(/"([^"\n]*)"|'([^'\n]*)'|`([^`]*)`|>([^<>{}\n]+)</g)) {
    found.push((match[1] ?? match[2] ?? match[3] ?? match[4] ?? "").replaceAll(/\$\{[^}]*\}/g, ""));
  }
  return found;
}

/** The British word in a user-facing string, or undefined. */
export function britishIn({ text }: { text: string }): string | undefined {
  const hit = BRITISH.exec(text);
  if (!hit) return undefined;
  // Single tokens are identifiers / stored values, except the capitalized label.
  if (!/\s/.test(text.trim()) && hit[0] !== "Cancelled" && hit[0] !== "Cancelling") return undefined;
  return hit[0];
}

/**
 * The prose of a docs page: fenced code, inline code spans, link targets and
 * bare URLs are dropped (they hold stored values, slugs and identifiers).
 */
export function docsProseOf({ source }: { source: string }): string[] {
  const lines: string[] = [];
  let fenced = false;
  for (const line of source.split("\n")) {
    if (line.trimStart().startsWith("```")) {
      fenced = !fenced;
      continue;
    }
    if (fenced) continue;
    lines.push(line.replaceAll(/`[^`]*`|\]\([^)]*\)|https?:\/\/\S+/g, " "));
  }
  return lines;
}

/** Words that end in -ise in American English too. */
const ISE_WORDS =
  /^(?:.*(?:promise|raise|noise|rise|wise|precise|concise|premise|disguise|clockwise)|advertise|exercise|enterprise|comprise|surprise|supervise|revise|advise|improvise|devise|franchise|expertise|demise|excise|incise|imprecise|merchandise|televise|otherwise|likewise|poise|praise|cruise|bruise|despise|treatise|heise|chise|vise)$/;

const ISE = /^([a-z]*[a-z])is(?:e|es|ed|er|ers|ing|ation|ations|able)$/;
const BRITISH_STEM = /(?:colour|behaviour|honour|flavour|neighbour|favour|labour|humour|endeavour|armour|rigour)/;

/** The words of a text or an identifier: "normaliseScriptReturn" is three of them. */
function wordsOf({ text }: { text: string }): string[] {
  return text
    .replaceAll(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replaceAll(/([A-Z])([A-Z][a-z])/g, "$1 $2")
    .toLowerCase()
    .split(/[^a-z]+/);
}

/**
 * A British -ise/-isation or -our word anywhere in a source line: comments,
 * identifiers and copy alike. Unlike {@link britishIn} it needs no word list
 * for the -ise family, so a verb nobody thought of is caught too.
 */
export function britishSpellingIn({ line }: { line: string }): string | undefined {
  return wordsOf({ text: line }).find((word) => {
    if (BRITISH_STEM.test(word)) return true;
    const stem = ISE.exec(word)?.[1];
    if (stem === undefined || stem.length < 3) return false;
    return !ISE_WORDS.test(`${stem}ise`) && !/(?:list|reg|adm|perm|comm|em|dism|publ|van|fin|pun|dem|ra|pra|bas|cris|bru|cru)$/.test(stem);
  });
}
