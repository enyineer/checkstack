import { replaceAiToolPlaceholders } from "./ai-exposure";
import { countLabel } from "./count-label";
import type {
  ProcedureDocs,
  ProcedureDocsError,
  ProcedureDocsExample,
  ProcedureMetadata,
} from "./types";

/** The metadata fields the docs resolver reads. */
export type DocumentableMeta = Pick<
  ProcedureMetadata,
  "userType" | "operationType" | "access" | "docs" | "ai" | "deletes"
> &
  Partial<Pick<ProcedureMetadata, "deprecated">>;

/** How a call changes state, for the reference page and agents. */
export type ProcedureEffect = "read" | "mutate" | "destructive";

/** Where the summary came from. `none` is a gap `check:api-docs` rejects. */
export type ProcedureDocsSource = "docs" | "ai" | "none";

/** One procedure's documentation after every fallback is applied. */
export interface ResolvedProcedureDocs {
  /** One line, plain text, no trailing period. */
  summary: string;
  /** Markdown with no `{{tool:...}}` placeholders. May equal the summary. */
  description: string;
  /** What a successful call changes beyond its own record. */
  sideEffects: string[];
  /** Usage notes (pagination, limits, requirements) authored in `docs.notes`. */
  notes: string[];
  /** Authored errors followed by the standard ones that apply. */
  errors: ProcedureDocsError[];
  /** `true` for reads and declared-idempotent writes; `undefined` = not guaranteed. */
  idempotent: boolean | undefined;
  effect: ProcedureEffect;
  examples: ProcedureDocsExample[];
  source: ProcedureDocsSource;
}

/** Longest summary the reference page shows on one line. */
export const MAX_SUMMARY_LENGTH = 200;

const ABBREVIATIONS = new Set(["e.g", "i.e", "vs", "etc", "approx", "incl"]);

/**
 * Render `{{tool:<name>}}` placeholders for a human reader: the endpoint name
 * in backticks (markdown) or bare (plain text).
 */
export function renderDocsPlaceholders({
  text,
  markdown = true,
}: {
  text: string;
  markdown?: boolean;
}): string {
  return replaceAiToolPlaceholders({
    text,
    replace: ({ name }) => (markdown ? `\`${name}\`` : name),
  });
}

/**
 * The first sentence of `text`, without its trailing period and capped at
 * {@link MAX_SUMMARY_LENGTH} characters on a word boundary. A period inside an
 * abbreviation ("e.g.") or a dotted name ("catalog.listSystems") does not end
 * the sentence.
 */
export function firstSentence({ text }: { text: string }): string {
  const flat = text.replaceAll(/\s+/g, " ").trim();
  let end = flat.length;
  for (let index = 0; index < flat.length; index++) {
    const char = flat[index];
    if (char !== "." && char !== "!" && char !== "?") continue;
    const next = flat[index + 1];
    if (next !== undefined && next !== " ") continue;
    const word = (flat.slice(0, index).split(" ").pop() ?? "")
      .toLowerCase()
      .replace(/^[^a-z]+/, "");
    if (char === "." && ABBREVIATIONS.has(word)) continue;
    end = index;
    break;
  }
  const sentence = flat.slice(0, end).trim();
  if (sentence.length <= MAX_SUMMARY_LENGTH) return sentence;
  const cut = sentence.slice(0, MAX_SUMMARY_LENGTH - 1);
  const lastSpace = cut.lastIndexOf(" ");
  return `${(lastSpace > 80 ? cut.slice(0, lastSpace) : cut).trimEnd()}…`;
}

/** Effect of a procedure: `ai.effect` when declared, else derived. */
export function procedureEffect({
  meta,
}: {
  meta: Pick<ProcedureMetadata, "operationType" | "ai" | "deletes">;
}): ProcedureEffect {
  const ai = meta.ai;
  if (ai && "effect" in ai) return ai.effect;
  if (meta.operationType === "query") return "read";
  return meta.deletes ? "destructive" : "mutate";
}

/** The standard errors every call can produce, filtered to those that apply. */
export function standardProcedureErrors({
  meta,
}: {
  meta: Pick<ProcedureMetadata, "userType" | "access">;
}): ProcedureDocsError[] {
  const errors: ProcedureDocsError[] = [
    {
      code: "BAD_REQUEST",
      when: "The input does not match the input schema. `data` lists every failing field.",
    },
  ];
  if (meta.userType !== "anonymous" && meta.userType !== "public") {
    errors.push({
      code: "UNAUTHORIZED",
      when: "No valid session or application key was sent.",
    });
  }
  if (meta.userType !== "anonymous") {
    errors.push({
      code: "FORBIDDEN",
      when:
        meta.userType === "service"
          ? "The caller is not a trusted backend service."
          : "The caller lacks the required access rule or team grant, or the object is outside their scope.",
    });
  }
  return errors;
}

function derivedSideEffects({
  meta,
  effect,
}: {
  meta: DocumentableMeta;
  effect: ProcedureEffect;
}): string[] {
  if (effect === "read") return ["None. Read-only: nothing is changed."];
  const effects: string[] = [];
  if (meta.deletes) {
    effects.push(
      "Permanently deletes the object and removes the team grants that point at it.",
    );
  } else if (effect === "destructive") {
    effects.push("Removes or irreversibly changes stored data.");
  } else {
    effects.push("Writes data.");
  }
  return effects;
}

/**
 * Merge the authored `docs` with everything the platform can derive: summary
 * and description from `ai.description`, the effect from `ai.effect` /
 * `operationType`, side effects from the effect and `deletes`, standard
 * errors from the access model. Pure; used by OpenAPI, the reference page,
 * the MCP tools and `check:api-docs`.
 */
export function resolveProcedureDocs({
  meta,
}: {
  meta: DocumentableMeta;
}): ResolvedProcedureDocs {
  const authored: ProcedureDocs | undefined = meta.docs;
  const aiDescription =
    meta.ai && "description" in meta.ai ? meta.ai.description : undefined;
  const effect = procedureEffect({ meta });

  let summary = "";
  let source: ProcedureDocsSource = "none";
  if (authored?.summary?.trim()) {
    summary = renderDocsPlaceholders({
      text: authored.summary.trim(),
      markdown: false,
    });
    source = "docs";
  } else if (aiDescription?.trim()) {
    summary = firstSentence({
      text: renderDocsPlaceholders({ text: aiDescription, markdown: false }),
    });
    source = "ai";
  }

  const descriptionSource = authored?.description ?? aiDescription ?? "";
  const description = renderDocsPlaceholders({
    text: descriptionSource.trim(),
  });

  const authoredErrors = authored?.errors ?? [];
  const standard = standardProcedureErrors({ meta }).filter(
    (candidate) => !authoredErrors.some((e) => e.code === candidate.code),
  );

  return {
    summary,
    description,
    sideEffects:
      authored?.sideEffects?.map((text) =>
        renderDocsPlaceholders({ text }),
      ) ?? derivedSideEffects({ meta, effect }),
    notes: authored?.notes?.map((text) => renderDocsPlaceholders({ text })) ?? [],
    errors: [...authoredErrors, ...standard],
    idempotent: effect === "read" ? true : authored?.idempotent,
    effect,
    examples: authored?.examples ?? [],
    source,
  };
}

function isNonEmpty(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

/**
 * Validate one procedure's documentation. Returns the list of problems (empty
 * when the procedure is documented). Every procedure needs a resolvable
 * summary: an authored `docs.summary`, or an `ai.description` to derive it
 * from.
 */
export function auditProcedureDocs({
  meta,
}: {
  meta: DocumentableMeta;
}): string[] {
  const problems: string[] = [];
  const docs: unknown = meta.docs;
  if (docs !== undefined) {
    if (typeof docs !== "object" || docs === null) {
      return ["`docs` must be an object"];
    }
    const record = docs as Record<string, unknown>;
    if (!isNonEmpty(record.summary)) {
      problems.push("`docs.summary` must be a non-empty string");
    } else if (record.summary.length > MAX_SUMMARY_LENGTH) {
      problems.push(
        `\`docs.summary\` is ${countLabel({ count: record.summary.length, singular: "character" })}; keep it under ${MAX_SUMMARY_LENGTH} (one line)`,
      );
    } else if (record.summary.includes("{{tool:")) {
      problems.push("`docs.summary` must be plain text (no {{tool:...}} placeholders)");
    }
    if (record.description !== undefined && !isNonEmpty(record.description)) {
      problems.push("`docs.description` must be a non-empty string when set");
    }
    for (const key of ["sideEffects", "notes"] as const) {
      const list = record[key];
      if (list === undefined) continue;
      if (!Array.isArray(list) || list.length === 0 || !list.every((entry) => isNonEmpty(entry))) {
        problems.push(`\`docs.${key}\` must be a non-empty array of non-empty strings`);
      }
    }
    if (record.errors !== undefined) {
      const errors = record.errors;
      const valid =
        Array.isArray(errors) &&
        errors.length > 0 &&
        errors.every(
          (entry) =>
            typeof entry === "object" &&
            entry !== null &&
            /^[A-Z][A-Z_]+$/.test(String((entry as { code?: unknown }).code)) &&
            isNonEmpty((entry as { when?: unknown }).when),
        );
      if (!valid) {
        problems.push(
          "`docs.errors` must be a non-empty array of { code: UPPER_SNAKE_CASE, when: string }",
        );
      }
    }
    if (record.idempotent !== undefined && typeof record.idempotent !== "boolean") {
      problems.push("`docs.idempotent` must be a boolean when set");
    }
    if (record.examples !== undefined) {
      const examples = record.examples;
      const valid =
        Array.isArray(examples) &&
        examples.length > 0 &&
        examples.every(
          (entry) =>
            typeof entry === "object" &&
            entry !== null &&
            isNonEmpty((entry as { title?: unknown }).title),
        );
      if (!valid) {
        problems.push("`docs.examples` must be a non-empty array of { title, input?, output? }");
      }
    }
    const texts = [
      record.summary,
      record.description,
      ...((record.sideEffects as unknown[] | undefined) ?? []),
      ...((record.notes as unknown[] | undefined) ?? []),
    ].filter((value): value is string => typeof value === "string");
    if (texts.some((text) => text.includes("—"))) {
      problems.push("docs text must not contain em dashes (use a hyphen or rewrite)");
    }
  }
  // Presence is enforced by the type: `docs` is required on every user, public
  // and authenticated procedure, so only the content of what IS declared is
  // audited here.
  return problems;
}

/** Audit a map of `procedureKey -> metadata` for one contract. */
export function auditContractDocs({
  procedures,
}: {
  procedures: ReadonlyMap<string, DocumentableMeta>;
}): Array<{ procedure: string; message: string }> {
  const gaps: Array<{ procedure: string; message: string }> = [];
  for (const [procedure, meta] of procedures) {
    const problems = auditProcedureDocs({ meta });
    if (problems.length > 0) {
      gaps.push({ procedure, message: problems.join("; ") });
    }
  }
  return gaps;
}
